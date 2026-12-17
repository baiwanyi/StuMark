-- 家长轮换家庭码：作废旧码并签发新码，旧码立即无法用于孩子端解析与 PIN 登录。
-- 关键不变量：强制 family_id 过滤；只把 active 码转为 rotated 并保留一条旧码供追溯；
-- 新码由服务端生成后传入（高熵随机），租户内 active 码唯一；写审计留痕；只授 service_role。

CREATE OR REPLACE FUNCTION public.cb_family_code_rotate(
    p_family_id bigint, p_member_id bigint, p_new_code varchar
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE
    v_new_id bigint;
BEGIN
    IF p_family_id IS NULL OR p_family_id <= 0 OR p_member_id IS NULL OR p_member_id <= 0
       OR p_new_code IS NULL OR length(p_new_code) = 0 OR length(p_new_code) > 32 THEN
        RAISE EXCEPTION 'INVALID_FAMILY_CODE_ROTATE_INPUT';
    END IF;

    -- 唯一索引 uk_family_active_code(family_id, status) 每租户仅容一条 rotated，先清理上一条旧码。
    DELETE FROM public.family_codes WHERE family_id = p_family_id AND status = 'rotated';

    UPDATE public.family_codes
       SET status = 'rotated', rotated_at = CURRENT_TIMESTAMP
     WHERE family_id = p_family_id AND status = 'active';
    IF NOT FOUND THEN
        RETURN jsonb_build_object('found', false);
    END IF;

    INSERT INTO public.family_codes (family_id, code, status)
    VALUES (p_family_id, p_new_code, 'active')
    RETURNING id INTO v_new_id;

    INSERT INTO public.audit_logs (
        family_id, actor_member_id, actor_role, action, resource_type, resource_id, result, reason
    ) VALUES (
        p_family_id, p_member_id, 'owner', 'family.code_rotate', 'family_code', v_new_id::varchar,
        'success', '家庭码已轮换'
    );

    RETURN jsonb_build_object('found', true, 'code', p_new_code);
END;
$function$;

DO $auth$
DECLARE fn record;
BEGIN
    FOR fn IN SELECT proname, oidvectortypes(proargtypes) AS args FROM pg_proc
              WHERE pronamespace = 'public'::regnamespace AND proname = 'cb_family_code_rotate'
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION public.%I(%s) FROM PUBLIC, anon, authenticated', fn.proname, fn.args);
        EXECUTE format('GRANT EXECUTE ON FUNCTION public.%I(%s) TO service_role', fn.proname, fn.args);
    END LOOP;
END;
$auth$;
