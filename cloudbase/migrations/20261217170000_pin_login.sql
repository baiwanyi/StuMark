-- 孩子端家庭码 + PIN 登录：家庭码解析孩子、家长为孩子设置 PIN、PIN 校验与失败锁定、限流计数。
-- 依据 docs/account-permission-design.md 方案 A（272-286）：家庭码解析仅返回孩子概要；孩子档案须属于家庭；
-- 6 位 PIN 加盐不可逆哈希（服务端 scrypt 计算后传入哈希），失败原子递增、5 次锁 15 分钟、成功清零；
-- PIN 重置递增 token_version 使旧令牌失效；家庭码解析与 PIN 登录分别限流。
-- 关键不变量：全部只授 service_role；孩子 member 以 login_type='pin'/role='child' 且 openid 为空创建，
-- 通过 member_child_bindings(relation='self') 绑定孩子档案；PIN 明文从不进入数据库。

-- 限流计数表：按作用域+键+时间窗计数，独立于审计日志。
CREATE TABLE IF NOT EXISTS public.auth_rate_limits (
    bucket_key  VARCHAR(191) PRIMARY KEY,
    hits        INTEGER NOT NULL DEFAULT 0 CHECK (hits >= 0),
    expires_at  TIMESTAMPTZ(3) NOT NULL,
    created_at  TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at  TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_rate_limit_expire ON public.auth_rate_limits (expires_at);

-- 限流命中：作用域与键由服务端构造（不含密钥明文），时间窗内计数超上限返回 not_allowed。
CREATE OR REPLACE FUNCTION public.cb_auth_rate_limit_hit(
    p_scope varchar, p_key varchar, p_limit integer, p_window_seconds integer
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE
    v_bucket text;
    v_now timestamptz := CURRENT_TIMESTAMP;
    v_hits integer;
BEGIN
    v_bucket := p_scope || ':' || p_key;
    INSERT INTO public.auth_rate_limits (bucket_key, hits, expires_at)
    VALUES (v_bucket, 1, v_now + (p_window_seconds || ' seconds')::interval)
    ON CONFLICT (bucket_key) DO UPDATE
    SET hits = CASE
            WHEN public.auth_rate_limits.expires_at <= v_now THEN 1
            ELSE public.auth_rate_limits.hits + 1
        END,
        expires_at = CASE
            WHEN public.auth_rate_limits.expires_at <= v_now
                THEN v_now + (p_window_seconds || ' seconds')::interval
            ELSE public.auth_rate_limits.expires_at
        END,
        updated_at = v_now
    RETURNING hits INTO v_hits;
    RETURN jsonb_build_object('allowed', v_hits <= p_limit, 'hits', v_hits);
END;
$function$;

-- 家庭码解析：返回家庭下 active 孩子概要与是否已设置 PIN，不含任何学习数据。
CREATE OR REPLACE FUNCTION public.cb_family_resolve_children(p_family_code varchar)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE
    v_family_id bigint;
    v_items jsonb;
BEGIN
    SELECT f.id INTO v_family_id
    FROM public.families f
    JOIN public.family_codes c ON c.family_id = f.id
    WHERE c.code = p_family_code AND c.status = 'active' AND f.status = 'active';
    IF NOT FOUND THEN
        RETURN jsonb_build_object('found', false, 'children', '[]'::jsonb);
    END IF;

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'childProfileId', cp.id, 'nickname', cp.nickname, 'grade', cp.grade,
        'hasPin', EXISTS (
            SELECT 1 FROM public.member_child_bindings b
            JOIN public.members m ON m.id = b.member_id
            WHERE b.child_profile_id = cp.id
              AND m.login_type = 'pin' AND m.role = 'child'
              AND m.status = 'active' AND m.pin_hash IS NOT NULL
        )
    ) ORDER BY cp.id), '[]'::jsonb)
    INTO v_items
    FROM public.child_profiles cp
    WHERE cp.family_id = v_family_id AND cp.status = 'active';
    RETURN jsonb_build_object('found', true, 'familyId', v_family_id, 'children', v_items);
END;
$function$;

-- 家长为孩子设置/重置 PIN：创建或更新 pin member，重置时递增 token_version 使旧令牌失效。
CREATE OR REPLACE FUNCTION public.cb_child_pin_set(
    p_family_id bigint,
    p_child_profile_id bigint,
    p_nickname varchar,
    p_pin_hash varchar
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE
    v_member_id bigint;
    v_version bigint;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.child_profiles
                   WHERE id = p_child_profile_id AND family_id = p_family_id AND status = 'active') THEN
        RETURN jsonb_build_object('ok', false, 'reason', 'child_not_found');
    END IF;
    IF p_pin_hash IS NULL OR length(p_pin_hash) = 0 OR length(p_pin_hash) > 255 THEN
        RETURN jsonb_build_object('ok', false, 'reason', 'invalid_hash');
    END IF;

    SELECT m.id INTO v_member_id
    FROM public.members m
    JOIN public.member_child_bindings b ON b.member_id = m.id
    WHERE b.child_profile_id = p_child_profile_id
      AND m.login_type = 'pin' AND m.role = 'child'
    LIMIT 1;

    IF v_member_id IS NULL THEN
        INSERT INTO public.members (family_id, role, login_type, nickname, status, pin_hash)
        VALUES (p_family_id, 'child', 'pin', COALESCE(NULLIF(p_nickname, ''), '孩子'), 'active', p_pin_hash)
        RETURNING id, token_version INTO v_member_id, v_version;
        INSERT INTO public.member_child_bindings (member_id, child_profile_id, relation)
        VALUES (v_member_id, p_child_profile_id, 'self');
    ELSE
        UPDATE public.members
        SET pin_hash = p_pin_hash, pin_fail_count = 0, pin_locked_until = NULL,
            token_version = token_version + 1, updated_at = CURRENT_TIMESTAMP
        WHERE id = v_member_id
        RETURNING token_version INTO v_version;
    END IF;

    RETURN jsonb_build_object('ok', true, 'memberId', v_member_id, 'tokenVersion', v_version);
END;
$function$;

-- PIN 登录查询：家庭码+孩子档案定位 pin member，返回哈希与锁定状态供服务端校验。
CREATE OR REPLACE FUNCTION public.cb_auth_pin_lookup(
    p_family_code varchar, p_child_profile_id bigint
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE
    v_family_id bigint;
    v_row record;
BEGIN
    SELECT f.id INTO v_family_id
    FROM public.families f
    JOIN public.family_codes c ON c.family_id = f.id
    WHERE c.code = p_family_code AND c.status = 'active' AND f.status = 'active';
    IF NOT FOUND THEN
        RETURN jsonb_build_object('found', false, 'reason', 'bad_code');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.child_profiles
                   WHERE id = p_child_profile_id AND family_id = v_family_id AND status = 'active') THEN
        RETURN jsonb_build_object('found', false, 'reason', 'child_not_in_family');
    END IF;

    SELECT m.id AS member_id, m.family_id, m.pin_hash, m.pin_fail_count, m.pin_locked_until,
           m.token_version, m.status
    INTO v_row
    FROM public.members m
    JOIN public.member_child_bindings b ON b.member_id = m.id
    WHERE b.child_profile_id = p_child_profile_id
      AND m.login_type = 'pin' AND m.role = 'child'
    LIMIT 1;
    IF NOT FOUND OR v_row.pin_hash IS NULL OR v_row.status <> 'active' THEN
        RETURN jsonb_build_object('found', false, 'reason', 'no_pin');
    END IF;

    RETURN jsonb_build_object(
        'found', true, 'memberId', v_row.member_id, 'familyId', v_row.family_id,
        'pinHash', v_row.pin_hash, 'failCount', v_row.pin_fail_count,
        'lockedUntil', v_row.pin_locked_until, 'tokenVersion', v_row.token_version
    );
END;
$function$;

-- PIN 失败原子递增：达 5 次置锁定 15 分钟；锁定期内由服务端前置拦截，此处仅记录失败。
CREATE OR REPLACE FUNCTION public.cb_auth_pin_fail(p_member_id bigint, p_now timestamptz)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_count integer; v_locked timestamptz;
BEGIN
    UPDATE public.members
    SET pin_fail_count = pin_fail_count + 1,
        pin_locked_until = CASE
            WHEN pin_fail_count + 1 >= 5 THEN p_now + interval '15 minutes'
            ELSE pin_locked_until
        END,
        updated_at = p_now
    WHERE id = p_member_id
    RETURNING pin_fail_count, pin_locked_until INTO v_count, v_locked;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false);
    END IF;
    RETURN jsonb_build_object(
        'ok', true, 'failCount', v_count,
        'locked', v_locked IS NOT NULL AND v_locked > p_now,
        'lockedUntil', v_locked
    );
END;
$function$;

-- PIN 成功：清零失败计数与锁定，刷新登录时间，返回当前令牌版本用于签发。
CREATE OR REPLACE FUNCTION public.cb_auth_pin_success(p_member_id bigint, p_now timestamptz)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_version bigint; v_family bigint;
BEGIN
    UPDATE public.members
    SET pin_fail_count = 0, pin_locked_until = NULL, last_login_at = p_now, updated_at = p_now
    WHERE id = p_member_id
    RETURNING token_version, family_id INTO v_version, v_family;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false);
    END IF;
    RETURN jsonb_build_object('ok', true, 'tokenVersion', v_version, 'familyId', v_family);
END;
$function$;

-- 统一授权：仅 service_role。
DO $auth$
DECLARE fn record;
BEGIN
    FOR fn IN SELECT proname, oidvectortypes(proargtypes) AS args FROM pg_proc
              WHERE pronamespace = 'public'::regnamespace
                AND proname IN (
                    'cb_auth_rate_limit_hit', 'cb_family_resolve_children',
                    'cb_child_pin_set', 'cb_auth_pin_lookup',
                    'cb_auth_pin_fail', 'cb_auth_pin_success'
                )
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION public.%I(%s) FROM PUBLIC, anon, authenticated', fn.proname, fn.args);
        EXECUTE format('GRANT EXECUTE ON FUNCTION public.%I(%s) TO service_role', fn.proname, fn.args);
    END LOOP;
END;
$auth$;
