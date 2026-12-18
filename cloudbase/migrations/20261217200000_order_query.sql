-- 订单状态查询 RPC：按家庭+订单号返回白名单字段，供前端轮询支付结果。
-- 关键不变量：强制 family_id 过滤；仅 service_role；jsonb 包装规避 falsy 归一。

CREATE OR REPLACE FUNCTION public.cb_billing_order_get(
    p_family_id bigint, p_order_no varchar
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_row public.orders%ROWTYPE;
BEGIN
    SELECT * INTO v_row FROM public.orders
     WHERE order_no = p_order_no AND family_id = p_family_id;
    IF NOT FOUND THEN RETURN jsonb_build_object('found', false); END IF;
    RETURN jsonb_build_object('found', true, 'id', v_row.id, 'orderNo', v_row.order_no,
        'status', v_row.status, 'creditAmount', v_row.credit_amount, 'amountFen', v_row.amount_fen,
        'deliveredAt', v_row.delivered_at);
END;
$function$;

DO $auth$
DECLARE fn record;
BEGIN
    FOR fn IN SELECT proname, oidvectortypes(proargtypes) AS args FROM pg_proc
              WHERE pronamespace = 'public'::regnamespace AND proname = 'cb_billing_order_get'
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION public.%I(%s) FROM PUBLIC, anon, authenticated', fn.proname, fn.args);
        EXECUTE format('GRANT EXECUTE ON FUNCTION public.%I(%s) TO service_role', fn.proname, fn.args);
    END LOOP;
END;
$auth$;
