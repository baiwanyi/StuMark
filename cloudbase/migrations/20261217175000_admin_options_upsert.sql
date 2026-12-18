-- 家长更新家庭选项：按家庭归属修改单条规则的 jsonb 值，写审计留痕。
-- 关键不变量：强制 family_id 过滤；category/key 非空且长度受限；操作者须为本家庭有效成员且非孩子；
-- 入参全部参数化不拼接 SQL；仅授 service_role，沿用 (family_id, category, key) 唯一键做幂等写入。

CREATE OR REPLACE FUNCTION public.cb_admin_options_upsert(
    p_family_id bigint, p_member_id bigint, p_category varchar, p_key varchar, p_value jsonb
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE
    v_actor_role varchar;
    v_option_id bigint;
BEGIN
    IF p_family_id IS NULL OR p_family_id <= 0 OR p_member_id IS NULL OR p_member_id <= 0
       OR p_category IS NULL OR length(p_category) = 0 OR length(p_category) > 32
       OR p_key IS NULL OR length(p_key) = 0 OR length(p_key) > 64
       OR p_value IS NULL THEN
        RAISE EXCEPTION 'INVALID_OPTION_UPDATE_INPUT';
    END IF;

    SELECT role INTO v_actor_role FROM public.members
     WHERE id = p_member_id AND family_id = p_family_id AND status = 'active';
    IF NOT FOUND OR v_actor_role = 'child' THEN
        RAISE EXCEPTION 'OPTION_UPDATE_FORBIDDEN';
    END IF;

    INSERT INTO public.options (family_id, category, key, value)
    VALUES (p_family_id, p_category, p_key, p_value)
    ON CONFLICT (family_id, category, key) DO UPDATE SET value = EXCLUDED.value
    RETURNING id INTO v_option_id;

    INSERT INTO public.audit_logs (
        family_id, actor_member_id, actor_role, action, resource_type, resource_id, result, reason
    ) VALUES (
        p_family_id, p_member_id, v_actor_role, 'admin.option_update', 'option', v_option_id::varchar,
        'success', '家庭规则已更新'
    );

    RETURN jsonb_build_object('ok', true, 'id', v_option_id);
END;
$function$;

DO $auth$
DECLARE fn record;
BEGIN
    FOR fn IN SELECT proname, oidvectortypes(proargtypes) AS args FROM pg_proc
              WHERE pronamespace = 'public'::regnamespace AND proname = 'cb_admin_options_upsert'
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION public.%I(%s) FROM PUBLIC, anon, authenticated', fn.proname, fn.args);
        EXECUTE format('GRANT EXECUTE ON FUNCTION public.%I(%s) TO service_role', fn.proname, fn.args);
    END LOOP;
END;
$auth$;
