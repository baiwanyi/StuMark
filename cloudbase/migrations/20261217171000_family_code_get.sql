-- 家长中心读取当前家庭码：供家长复制给孩子端登录，与孩子端家庭码解析配对。
-- 关键不变量：强制 family_id 过滤，只返回 active 码；只授 service_role；码为登录凭据，仅家长角色可取。

CREATE OR REPLACE FUNCTION public.cb_family_code_get(p_family_id bigint)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_code varchar(32);
BEGIN
    SELECT code INTO v_code FROM public.family_codes
    WHERE family_id = p_family_id AND status = 'active';
    IF NOT FOUND THEN
        RETURN jsonb_build_object('found', false);
    END IF;
    RETURN jsonb_build_object('found', true, 'code', v_code);
END;
$function$;

DO $auth$
DECLARE fn record;
BEGIN
    FOR fn IN SELECT proname, oidvectortypes(proargtypes) AS args FROM pg_proc
              WHERE pronamespace = 'public'::regnamespace AND proname = 'cb_family_code_get'
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION public.%I(%s) FROM PUBLIC, anon, authenticated', fn.proname, fn.args);
        EXECUTE format('GRANT EXECUTE ON FUNCTION public.%I(%s) TO service_role', fn.proname, fn.args);
    END LOOP;
END;
$auth$;
