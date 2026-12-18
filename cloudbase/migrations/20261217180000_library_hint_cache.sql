-- 题库 AI 思路缓存写回：worker 生成思路后按家庭+题目写回 answer_hint，供后续同题命中免扣。
-- 关键不变量：强制 family_id 过滤；题目须存在且 active；hint 非 null；只授 service_role。
-- 幂等：重复写回覆盖同一列，不改其它字段；缓存判定由服务层读 cb_library_item_get 完成。

CREATE OR REPLACE FUNCTION public.cb_library_set_answer_hint(
    p_family_id bigint, p_item_id bigint, p_hint jsonb
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
BEGIN
    IF p_family_id IS NULL OR p_family_id <= 0 OR p_item_id IS NULL OR p_item_id <= 0 OR p_hint IS NULL THEN
        RAISE EXCEPTION 'INVALID_LIBRARY_HINT_CACHE_INPUT';
    END IF;
    UPDATE public.library_items SET answer_hint = p_hint
     WHERE id = p_item_id AND family_id = p_family_id AND status = 'active';
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false); END IF;
    RETURN jsonb_build_object('ok', true);
END;
$function$;

DO $auth$
DECLARE fn record;
BEGIN
    FOR fn IN SELECT proname, oidvectortypes(proargtypes) AS args FROM pg_proc
              WHERE pronamespace = 'public'::regnamespace AND proname = 'cb_library_set_answer_hint'
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION public.%I(%s) FROM PUBLIC, anon, authenticated', fn.proname, fn.args);
        EXECUTE format('GRANT EXECUTE ON FUNCTION public.%I(%s) TO service_role', fn.proname, fn.args);
    END LOOP;
END;
$auth$;
