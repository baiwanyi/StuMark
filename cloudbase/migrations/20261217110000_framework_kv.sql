-- cloudbaseone 框架 KV 基础设施：建表 + 基础 RPC + 响应包装 RPC。
-- 来源：cloudbaseone/scripts/pg/migrations/20261217130000_cloudbaseone_kv_rpc.sql 与
-- 20261217140000_cloudbaseone_kv_rpc_wrap.sql，按本仓版本序列合并，内容逐字取自框架。
-- 框架的 jobs 任务锁、幂等/配额/熔断等状态依赖 cb_kv_* RPC；缺此迁移时调度任务报 cb_kv_insert 不存在。
-- 建表 DDL 取自 SDK buildPgKvSchemaSql；顺序固定为建表→基础RPC→包装RPC（包装版会 DROP 基础版并改返回 jsonb）。

CREATE TABLE IF NOT EXISTS public.cloudbaseone_kv (namespace TEXT NOT NULL, id TEXT NOT NULL, data JSONB NOT NULL, expire_at BIGINT, updated_at BIGINT NOT NULL, PRIMARY KEY (namespace, id));
CREATE INDEX IF NOT EXISTS cloudbaseone_kv_expire_idx ON public.cloudbaseone_kv (expire_at) WHERE expire_at IS NOT NULL;


-- cloudbaseone KV 持久化 RPC：为云函数内通过 app.rdb().rpc() 执行原子状态操作提供数据库函数。
-- 表为 public.cloudbaseone_kv(namespace, id, data jsonb, expire_at bigint, updated_at bigint)。
-- 所有函数 SECURITY DEFINER + 固定 search_path，校验与过期判定使用数据库时钟（毫秒）。
-- 仅授予 service_role 执行权限；表启用 RLS 并撤销 anon/authenticated 访问，浏览器侧不可直接读写。

ALTER TABLE public.cloudbaseone_kv ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.cloudbaseone_kv FROM PUBLIC;
REVOKE ALL ON TABLE public.cloudbaseone_kv FROM anon, authenticated;
GRANT USAGE ON SCHEMA public TO service_role;

CREATE OR REPLACE FUNCTION public.cb_kv_get(p_namespace text, p_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_now bigint := floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
    v_data jsonb;
BEGIN
    SELECT data INTO v_data
    FROM public.cloudbaseone_kv kv
    WHERE kv.namespace = p_namespace AND kv.id = p_id
      AND (kv.expire_at IS NULL OR kv.expire_at > v_now);
    IF NOT FOUND THEN
        RETURN NULL;
    END IF;
    RETURN v_data;
END;
$function$;

CREATE OR REPLACE FUNCTION public.cb_kv_set(p_namespace text, p_id text, p_data jsonb, p_expire_at bigint)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_now bigint := floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
BEGIN
    INSERT INTO public.cloudbaseone_kv AS kv (namespace, id, data, expire_at, updated_at)
    VALUES (p_namespace, p_id, p_data, p_expire_at, v_now)
    ON CONFLICT (namespace, id) DO UPDATE
    SET data = EXCLUDED.data, expire_at = EXCLUDED.expire_at, updated_at = EXCLUDED.updated_at;
END;
$function$;

CREATE OR REPLACE FUNCTION public.cb_kv_insert(p_namespace text, p_id text, p_data jsonb, p_expire_at bigint)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_now bigint := floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
BEGIN
    INSERT INTO public.cloudbaseone_kv AS kv (namespace, id, data, expire_at, updated_at)
    VALUES (p_namespace, p_id, p_data, p_expire_at, v_now)
    ON CONFLICT (namespace, id) DO UPDATE
    SET data = EXCLUDED.data, expire_at = EXCLUDED.expire_at, updated_at = EXCLUDED.updated_at
    WHERE kv.expire_at IS NOT NULL AND kv.expire_at <= v_now;
    RETURN FOUND;
END;
$function$;

CREATE OR REPLACE FUNCTION public.cb_kv_update(
    p_namespace text, p_id text, p_patch jsonb, p_set_expire boolean, p_expire_at bigint
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_now bigint := floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
    v_count integer;
BEGIN
    UPDATE public.cloudbaseone_kv AS kv
    SET data = kv.data || p_patch,
        updated_at = v_now,
        expire_at = CASE WHEN p_set_expire THEN p_expire_at ELSE kv.expire_at END
    WHERE kv.namespace = p_namespace AND kv.id = p_id
      AND (kv.expire_at IS NULL OR kv.expire_at > v_now);
    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN v_count;
END;
$function$;

CREATE OR REPLACE FUNCTION public.cb_kv_update_where(
    p_namespace text, p_id text, p_condition jsonb, p_patch jsonb, p_set_expire boolean, p_expire_at bigint
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_now bigint := floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
    v_count integer;
BEGIN
    UPDATE public.cloudbaseone_kv AS kv
    SET data = kv.data || p_patch,
        updated_at = v_now,
        expire_at = CASE WHEN p_set_expire THEN p_expire_at ELSE kv.expire_at END
    WHERE kv.namespace = p_namespace AND kv.id = p_id
      AND (kv.expire_at IS NULL OR kv.expire_at > v_now)
      AND kv.data @> p_condition;
    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN v_count;
END;
$function$;

CREATE OR REPLACE FUNCTION public.cb_kv_replace_where(
    p_namespace text, p_id text, p_condition jsonb, p_patch jsonb, p_set_expire boolean, p_expire_at bigint
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_count integer;
BEGIN
    v_count := public.cb_kv_update_where(p_namespace, p_id, p_condition, p_patch, p_set_expire, p_expire_at);
    RETURN v_count = 1;
END;
$function$;

CREATE OR REPLACE FUNCTION public.cb_kv_update_where_lt(
    p_namespace text, p_id text, p_field text, p_value numeric, p_patch jsonb, p_set_expire boolean, p_expire_at bigint
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_now bigint := floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
    v_count integer;
BEGIN
    UPDATE public.cloudbaseone_kv AS kv
    SET data = kv.data || p_patch,
        updated_at = v_now,
        expire_at = CASE WHEN p_set_expire THEN p_expire_at ELSE kv.expire_at END
    WHERE kv.namespace = p_namespace AND kv.id = p_id
      AND (kv.expire_at IS NULL OR kv.expire_at > v_now)
      AND jsonb_typeof(kv.data -> p_field) = 'number'
      AND (kv.data ->> p_field)::numeric < p_value;
    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN v_count;
END;
$function$;

CREATE OR REPLACE FUNCTION public.cb_kv_update_where_gt(
    p_namespace text, p_id text, p_field text, p_value numeric, p_patch jsonb, p_set_expire boolean, p_expire_at bigint
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_now bigint := floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
    v_count integer;
BEGIN
    UPDATE public.cloudbaseone_kv AS kv
    SET data = kv.data || p_patch,
        updated_at = v_now,
        expire_at = CASE WHEN p_set_expire THEN p_expire_at ELSE kv.expire_at END
    WHERE kv.namespace = p_namespace AND kv.id = p_id
      AND (kv.expire_at IS NULL OR kv.expire_at > v_now)
      AND jsonb_typeof(kv.data -> p_field) = 'number'
      AND (kv.data ->> p_field)::numeric > p_value;
    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN v_count;
END;
$function$;

CREATE OR REPLACE FUNCTION public.cb_kv_inc(
    p_namespace text, p_id text, p_field text, p_delta numeric, p_initial jsonb, p_expire_at bigint
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_now bigint := floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
BEGIN
    INSERT INTO public.cloudbaseone_kv AS kv (namespace, id, data, expire_at, updated_at)
    VALUES (p_namespace, p_id, p_initial || jsonb_build_object(p_field, 0), p_expire_at, v_now)
    ON CONFLICT (namespace, id) DO UPDATE
    SET data = EXCLUDED.data, expire_at = EXCLUDED.expire_at, updated_at = EXCLUDED.updated_at
    WHERE kv.expire_at IS NOT NULL AND kv.expire_at <= v_now;
    UPDATE public.cloudbaseone_kv AS kv
    SET data = jsonb_set(kv.data, ARRAY[p_field], to_jsonb(COALESCE((kv.data ->> p_field)::numeric, 0) + p_delta)),
        updated_at = v_now
    WHERE kv.namespace = p_namespace AND kv.id = p_id
      AND (kv.expire_at IS NULL OR kv.expire_at > v_now);
END;
$function$;

CREATE OR REPLACE FUNCTION public.cb_kv_inc_where_less(
    p_namespace text, p_id text, p_field text, p_delta numeric, p_limit numeric
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_now bigint := floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
    v_count integer;
BEGIN
    UPDATE public.cloudbaseone_kv AS kv
    SET data = jsonb_set(kv.data, ARRAY[p_field], to_jsonb((kv.data ->> p_field)::numeric + p_delta)),
        updated_at = v_now
    WHERE kv.namespace = p_namespace AND kv.id = p_id
      AND (kv.expire_at IS NULL OR kv.expire_at > v_now)
      AND jsonb_typeof(kv.data -> p_field) = 'number'
      AND (kv.data ->> p_field)::numeric < p_limit;
    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN v_count;
END;
$function$;

CREATE OR REPLACE FUNCTION public.cb_kv_dec_if_exists(p_namespace text, p_id text, p_field text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_now bigint := floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
    v_count integer;
BEGIN
    UPDATE public.cloudbaseone_kv AS kv
    SET data = jsonb_set(kv.data, ARRAY[p_field], to_jsonb((kv.data ->> p_field)::numeric - 1)),
        updated_at = v_now
    WHERE kv.namespace = p_namespace AND kv.id = p_id
      AND (kv.expire_at IS NULL OR kv.expire_at > v_now)
      AND jsonb_typeof(kv.data -> p_field) = 'number'
      AND (kv.data ->> p_field)::numeric > 0;
    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN v_count;
END;
$function$;

CREATE OR REPLACE FUNCTION public.cb_kv_remove(p_namespace text, p_id text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_count integer;
BEGIN
    DELETE FROM public.cloudbaseone_kv
    WHERE namespace = p_namespace AND id = p_id;
    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN v_count;
END;
$function$;

CREATE OR REPLACE FUNCTION public.cb_kv_remove_where(p_namespace text, p_id text, p_condition jsonb)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_count integer;
BEGIN
    DELETE FROM public.cloudbaseone_kv AS kv
    WHERE kv.namespace = p_namespace AND kv.id = p_id
      AND kv.data @> p_condition;
    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN v_count;
END;
$function$;

CREATE OR REPLACE FUNCTION public.cb_kv_remove_expired(p_limit integer)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_now bigint := floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
    v_count integer;
BEGIN
    IF p_limit IS NULL OR p_limit <= 0 THEN
        RAISE EXCEPTION 'limit 必须是正整数';
    END IF;
    DELETE FROM public.cloudbaseone_kv
    WHERE ctid IN (
        SELECT ctid FROM public.cloudbaseone_kv
        WHERE expire_at IS NOT NULL AND expire_at <= v_now
        LIMIT p_limit
    );
    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN v_count;
END;
$function$;

REVOKE ALL ON FUNCTION public.cb_kv_get(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cb_kv_set(text, text, jsonb, bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cb_kv_insert(text, text, jsonb, bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cb_kv_update(text, text, jsonb, boolean, bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cb_kv_update_where(text, text, jsonb, jsonb, boolean, bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cb_kv_replace_where(text, text, jsonb, jsonb, boolean, bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cb_kv_update_where_lt(text, text, text, numeric, jsonb, boolean, bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cb_kv_update_where_gt(text, text, text, numeric, jsonb, boolean, bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cb_kv_inc(text, text, text, numeric, jsonb, bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cb_kv_inc_where_less(text, text, text, numeric, numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cb_kv_dec_if_exists(text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cb_kv_remove(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cb_kv_remove_where(text, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cb_kv_remove_expired(integer) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.cb_kv_get(text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.cb_kv_set(text, text, jsonb, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.cb_kv_insert(text, text, jsonb, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.cb_kv_update(text, text, jsonb, boolean, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.cb_kv_update_where(text, text, jsonb, jsonb, boolean, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.cb_kv_replace_where(text, text, jsonb, jsonb, boolean, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.cb_kv_update_where_lt(text, text, text, numeric, jsonb, boolean, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.cb_kv_update_where_gt(text, text, text, numeric, jsonb, boolean, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.cb_kv_inc(text, text, text, numeric, jsonb, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.cb_kv_inc_where_less(text, text, text, numeric, numeric) TO service_role;
GRANT EXECUTE ON FUNCTION public.cb_kv_dec_if_exists(text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.cb_kv_remove(text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.cb_kv_remove_where(text, text, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.cb_kv_remove_expired(integer) TO service_role;

-- cloudbaseone KV RPC 响应包装迁移。
-- 原因：官方 app.rdb().rpc() 会把 false / 0 / null 等 falsy 标量响应归一为空对象 {}，
-- 与真实空对象无法区分；这里将非 void 函数改为返回 jsonb 包装对象：
--   cb_kv_get            -> {"data": <jsonb|null>}
--   cb_kv_insert         -> {"inserted": <boolean>}
--   cb_kv_replace_where  -> {"replaced": <boolean>}
--   其余计数函数          -> {"count": <integer>}
-- cb_kv_set 与 cb_kv_inc 保持 void（HTTP 204）。
-- PostgreSQL 不允许 CREATE OR REPLACE 修改返回类型，需先 DROP 再重建；重建后重新收紧权限。

DROP FUNCTION IF EXISTS public.cb_kv_get(text, text);
DROP FUNCTION IF EXISTS public.cb_kv_insert(text, text, jsonb, bigint);
DROP FUNCTION IF EXISTS public.cb_kv_update(text, text, jsonb, boolean, bigint);
DROP FUNCTION IF EXISTS public.cb_kv_update_where(text, text, jsonb, jsonb, boolean, bigint);
DROP FUNCTION IF EXISTS public.cb_kv_replace_where(text, text, jsonb, jsonb, boolean, bigint);
DROP FUNCTION IF EXISTS public.cb_kv_update_where_lt(text, text, text, numeric, jsonb, boolean, bigint);
DROP FUNCTION IF EXISTS public.cb_kv_update_where_gt(text, text, text, numeric, jsonb, boolean, bigint);
DROP FUNCTION IF EXISTS public.cb_kv_inc_where_less(text, text, text, numeric, numeric);
DROP FUNCTION IF EXISTS public.cb_kv_dec_if_exists(text, text, text);
DROP FUNCTION IF EXISTS public.cb_kv_remove(text, text);
DROP FUNCTION IF EXISTS public.cb_kv_remove_where(text, text, jsonb);
DROP FUNCTION IF EXISTS public.cb_kv_remove_expired(integer);

CREATE OR REPLACE FUNCTION public.cb_kv_get(p_namespace text, p_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_now bigint := floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
    v_data jsonb;
BEGIN
    SELECT data INTO v_data
    FROM public.cloudbaseone_kv kv
    WHERE kv.namespace = p_namespace AND kv.id = p_id
      AND (kv.expire_at IS NULL OR kv.expire_at > v_now);
    IF NOT FOUND THEN
        RETURN jsonb_build_object('data', NULL::jsonb);
    END IF;
    RETURN jsonb_build_object('data', v_data);
END;
$function$;

CREATE OR REPLACE FUNCTION public.cb_kv_insert(p_namespace text, p_id text, p_data jsonb, p_expire_at bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_now bigint := floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
BEGIN
    INSERT INTO public.cloudbaseone_kv AS kv (namespace, id, data, expire_at, updated_at)
    VALUES (p_namespace, p_id, p_data, p_expire_at, v_now)
    ON CONFLICT (namespace, id) DO UPDATE
    SET data = EXCLUDED.data, expire_at = EXCLUDED.expire_at, updated_at = EXCLUDED.updated_at
    WHERE kv.expire_at IS NOT NULL AND kv.expire_at <= v_now;
    RETURN jsonb_build_object('inserted', FOUND);
END;
$function$;

CREATE OR REPLACE FUNCTION public.cb_kv_update(
    p_namespace text, p_id text, p_patch jsonb, p_set_expire boolean, p_expire_at bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_now bigint := floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
    v_count integer;
BEGIN
    UPDATE public.cloudbaseone_kv AS kv
    SET data = kv.data || p_patch,
        updated_at = v_now,
        expire_at = CASE WHEN p_set_expire THEN p_expire_at ELSE kv.expire_at END
    WHERE kv.namespace = p_namespace AND kv.id = p_id
      AND (kv.expire_at IS NULL OR kv.expire_at > v_now);
    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN jsonb_build_object('count', v_count);
END;
$function$;

CREATE OR REPLACE FUNCTION public.cb_kv_update_where(
    p_namespace text, p_id text, p_condition jsonb, p_patch jsonb, p_set_expire boolean, p_expire_at bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_now bigint := floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
    v_count integer;
BEGIN
    UPDATE public.cloudbaseone_kv AS kv
    SET data = kv.data || p_patch,
        updated_at = v_now,
        expire_at = CASE WHEN p_set_expire THEN p_expire_at ELSE kv.expire_at END
    WHERE kv.namespace = p_namespace AND kv.id = p_id
      AND (kv.expire_at IS NULL OR kv.expire_at > v_now)
      AND kv.data @> p_condition;
    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN jsonb_build_object('count', v_count);
END;
$function$;

CREATE OR REPLACE FUNCTION public.cb_kv_replace_where(
    p_namespace text, p_id text, p_condition jsonb, p_patch jsonb, p_set_expire boolean, p_expire_at bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_result jsonb;
BEGIN
    v_result := public.cb_kv_update_where(p_namespace, p_id, p_condition, p_patch, p_set_expire, p_expire_at);
    RETURN jsonb_build_object('replaced', (v_result ->> 'count')::integer = 1);
END;
$function$;

CREATE OR REPLACE FUNCTION public.cb_kv_update_where_lt(
    p_namespace text, p_id text, p_field text, p_value numeric, p_patch jsonb, p_set_expire boolean, p_expire_at bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_now bigint := floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
    v_count integer;
BEGIN
    UPDATE public.cloudbaseone_kv AS kv
    SET data = kv.data || p_patch,
        updated_at = v_now,
        expire_at = CASE WHEN p_set_expire THEN p_expire_at ELSE kv.expire_at END
    WHERE kv.namespace = p_namespace AND kv.id = p_id
      AND (kv.expire_at IS NULL OR kv.expire_at > v_now)
      AND jsonb_typeof(kv.data -> p_field) = 'number'
      AND (kv.data ->> p_field)::numeric < p_value;
    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN jsonb_build_object('count', v_count);
END;
$function$;

CREATE OR REPLACE FUNCTION public.cb_kv_update_where_gt(
    p_namespace text, p_id text, p_field text, p_value numeric, p_patch jsonb, p_set_expire boolean, p_expire_at bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_now bigint := floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
    v_count integer;
BEGIN
    UPDATE public.cloudbaseone_kv AS kv
    SET data = kv.data || p_patch,
        updated_at = v_now,
        expire_at = CASE WHEN p_set_expire THEN p_expire_at ELSE kv.expire_at END
    WHERE kv.namespace = p_namespace AND kv.id = p_id
      AND (kv.expire_at IS NULL OR kv.expire_at > v_now)
      AND jsonb_typeof(kv.data -> p_field) = 'number'
      AND (kv.data ->> p_field)::numeric > p_value;
    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN jsonb_build_object('count', v_count);
END;
$function$;

CREATE OR REPLACE FUNCTION public.cb_kv_inc_where_less(
    p_namespace text, p_id text, p_field text, p_delta numeric, p_limit numeric
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_now bigint := floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
    v_count integer;
BEGIN
    UPDATE public.cloudbaseone_kv AS kv
    SET data = jsonb_set(kv.data, ARRAY[p_field], to_jsonb((kv.data ->> p_field)::numeric + p_delta)),
        updated_at = v_now
    WHERE kv.namespace = p_namespace AND kv.id = p_id
      AND (kv.expire_at IS NULL OR kv.expire_at > v_now)
      AND jsonb_typeof(kv.data -> p_field) = 'number'
      AND (kv.data ->> p_field)::numeric < p_limit;
    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN jsonb_build_object('count', v_count);
END;
$function$;

CREATE OR REPLACE FUNCTION public.cb_kv_dec_if_exists(p_namespace text, p_id text, p_field text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_now bigint := floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
    v_count integer;
BEGIN
    UPDATE public.cloudbaseone_kv AS kv
    SET data = jsonb_set(kv.data, ARRAY[p_field], to_jsonb((kv.data ->> p_field)::numeric - 1)),
        updated_at = v_now
    WHERE kv.namespace = p_namespace AND kv.id = p_id
      AND (kv.expire_at IS NULL OR kv.expire_at > v_now)
      AND jsonb_typeof(kv.data -> p_field) = 'number'
      AND (kv.data ->> p_field)::numeric > 0;
    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN jsonb_build_object('count', v_count);
END;
$function$;

CREATE OR REPLACE FUNCTION public.cb_kv_remove(p_namespace text, p_id text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_count integer;
BEGIN
    DELETE FROM public.cloudbaseone_kv
    WHERE namespace = p_namespace AND id = p_id;
    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN jsonb_build_object('count', v_count);
END;
$function$;

CREATE OR REPLACE FUNCTION public.cb_kv_remove_where(p_namespace text, p_id text, p_condition jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_count integer;
BEGIN
    DELETE FROM public.cloudbaseone_kv AS kv
    WHERE kv.namespace = p_namespace AND kv.id = p_id
      AND kv.data @> p_condition;
    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN jsonb_build_object('count', v_count);
END;
$function$;

CREATE OR REPLACE FUNCTION public.cb_kv_remove_expired(p_limit integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_now bigint := floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
    v_count integer;
BEGIN
    IF p_limit IS NULL OR p_limit <= 0 THEN
        RAISE EXCEPTION 'limit 必须是正整数';
    END IF;
    DELETE FROM public.cloudbaseone_kv
    WHERE ctid IN (
        SELECT ctid FROM public.cloudbaseone_kv
        WHERE expire_at IS NOT NULL AND expire_at <= v_now
        LIMIT p_limit
    );
    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN jsonb_build_object('count', v_count);
END;
$function$;

REVOKE ALL ON FUNCTION public.cb_kv_get(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cb_kv_set(text, text, jsonb, bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cb_kv_insert(text, text, jsonb, bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cb_kv_update(text, text, jsonb, boolean, bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cb_kv_update_where(text, text, jsonb, jsonb, boolean, bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cb_kv_replace_where(text, text, jsonb, jsonb, boolean, bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cb_kv_update_where_lt(text, text, text, numeric, jsonb, boolean, bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cb_kv_update_where_gt(text, text, text, numeric, jsonb, boolean, bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cb_kv_inc(text, text, text, numeric, jsonb, bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cb_kv_inc_where_less(text, text, text, numeric, numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cb_kv_dec_if_exists(text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cb_kv_remove(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cb_kv_remove_where(text, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cb_kv_remove_expired(integer) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.cb_kv_get(text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.cb_kv_set(text, text, jsonb, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.cb_kv_insert(text, text, jsonb, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.cb_kv_update(text, text, jsonb, boolean, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.cb_kv_update_where(text, text, jsonb, jsonb, boolean, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.cb_kv_replace_where(text, text, jsonb, jsonb, boolean, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.cb_kv_update_where_lt(text, text, text, numeric, jsonb, boolean, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.cb_kv_update_where_gt(text, text, text, numeric, jsonb, boolean, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.cb_kv_inc(text, text, text, numeric, jsonb, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.cb_kv_inc_where_less(text, text, text, numeric, numeric) TO service_role;
GRANT EXECUTE ON FUNCTION public.cb_kv_dec_if_exists(text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.cb_kv_remove(text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.cb_kv_remove_where(text, text, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.cb_kv_remove_expired(integer) TO service_role;
