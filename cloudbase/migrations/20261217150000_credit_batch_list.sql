-- S4 点数中心：批次构成查询 RPC，供展示订阅发放/购买/赠送批次与即将过期提醒。
-- 依据 docs/credit-terms.md A5：按来源展示批次、到期时间与即将过期标记（提前 7 天）。
-- 关键不变量：强制 family_id 过滤，只返回 active 且仍有剩余的批次；到期标记由服务端按 p_now 计算，
-- 客户端不传时间；排序为即将过期优先、到期时间升序；只授 service_role。

CREATE OR REPLACE FUNCTION public.cb_credit_batch_list(
    p_family_id bigint, p_now timestamptz, p_soon_days integer
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_items jsonb;
BEGIN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', id, 'source', source, 'remaining', remaining_credit,
        'total', total_credit, 'expiresAt', expires_at,
        'expiringSoon', expires_at <= p_now + make_interval(days => p_soon_days)
    ) ORDER BY expires_at, id), '[]'::jsonb)
    INTO v_items
    FROM public.credit_batches
    WHERE family_id = p_family_id AND status = 'active' AND remaining_credit > 0;
    RETURN jsonb_build_object('items', v_items);
END;
$function$;

-- 统一授权：仅 service_role。
DO $auth$
DECLARE fn record;
BEGIN
    FOR fn IN SELECT proname, oidvectortypes(proargtypes) AS args FROM pg_proc
              WHERE pronamespace = 'public'::regnamespace AND proname = 'cb_credit_batch_list'
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION public.%I(%s) FROM PUBLIC, anon, authenticated', fn.proname, fn.args);
        EXECUTE format('GRANT EXECUTE ON FUNCTION public.%I(%s) TO service_role', fn.proname, fn.args);
    END LOOP;
END;
$auth$;
