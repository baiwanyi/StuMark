-- 订单账务写 RPC：下单、支付回调置位、幂等发货、退款回收与查单扫描。
-- 关键不变量：所有写入强制 family_id / 幂等键 / 平台单号唯一约束；状态用条件更新 CAS 保证副作用一次；
-- 发货与审计同事务，点数经 cb_credit_apply + 批次承载，订阅按 (family_id, plan_code, period_start) 幂等；
-- 本迁移不依赖平台凭据与代币/道具模式，回调验签在 api 层完成，RPC 只接收已验签的规范化字段。

-- 下单：按幂等键建单，重复请求回放既有订单号。
CREATE OR REPLACE FUNCTION public.cb_order_create(
    p_family_id bigint, p_order_no varchar, p_order_type varchar, p_sku_code varchar,
    p_amount_fen integer, p_credit_amount bigint, p_idempotency_key varchar, p_platform varchar
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_id bigint;
BEGIN
    IF p_family_id IS NULL OR p_family_id <= 0 OR p_order_no IS NULL OR length(p_order_no) = 0
       OR p_order_type NOT IN ('subscription', 'topup') OR p_sku_code IS NULL OR length(p_sku_code) = 0
       OR p_amount_fen IS NULL OR p_amount_fen < 0 OR p_credit_amount IS NULL OR p_credit_amount < 0
       OR p_idempotency_key IS NULL OR length(p_idempotency_key) = 0 THEN
        RAISE EXCEPTION 'INVALID_ORDER_CREATE_INPUT';
    END IF;
    INSERT INTO public.orders (family_id, order_no, order_type, sku_code, amount_fen, credit_amount, idempotency_key, platform, status)
    VALUES (p_family_id, p_order_no, p_order_type, p_sku_code, p_amount_fen, p_credit_amount, p_idempotency_key, coalesce(p_platform, ''), 'created')
    ON CONFLICT (idempotency_key) DO NOTHING RETURNING id INTO v_id;
    IF v_id IS NULL THEN
        SELECT id INTO v_id FROM public.orders WHERE idempotency_key = p_idempotency_key;
        RETURN jsonb_build_object('orderId', v_id, 'replayed', true);
    END IF;
    RETURN jsonb_build_object('orderId', v_id, 'replayed', false);
END;
$function$;

-- 支付置位：按平台单号与金额校验，仅 created 可转 paid；重复回调回放。
CREATE OR REPLACE FUNCTION public.cb_order_mark_paid(
    p_family_id bigint, p_order_no varchar, p_platform_order_no varchar,
    p_amount_fen integer, p_platform varchar
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_order public.orders%ROWTYPE; v_updated int;
BEGIN
    SELECT * INTO v_order FROM public.orders
     WHERE order_no = p_order_no AND family_id = p_family_id;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_found'); END IF;
    IF v_order.amount_fen <> p_amount_fen THEN RETURN jsonb_build_object('ok', false, 'reason', 'amount_mismatch'); END IF;
    IF v_order.status <> 'created' THEN
        RETURN jsonb_build_object('ok', false, 'reason', 'status', 'status', v_order.status);
    END IF;
    UPDATE public.orders SET status = 'paid', platform_order_no = p_platform_order_no, platform = coalesce(p_platform, platform)
     WHERE id = v_order.id AND status = 'created';
    GET DIAGNOSTICS v_updated = ROW_COUNT;
    RETURN jsonb_build_object('ok', v_updated = 1, 'orderId', v_order.id);
END;
$function$;

-- 发货：仅 paid 可转 delivered；按订单类型发点数批次或建订阅，幂等键保证重复调用不重复发分。
CREATE OR REPLACE FUNCTION public.cb_order_deliver(
    p_family_id bigint, p_order_no varchar, p_period_start timestamptz, p_period_end timestamptz,
    p_actor_member_id bigint
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE
    v_order public.orders%ROWTYPE;
    v_updated int; v_apply jsonb; v_batch_id bigint; v_plan public.plans%ROWTYPE;
    v_credit_key text; v_batch_key text;
BEGIN
    SELECT * INTO v_order FROM public.orders WHERE order_no = p_order_no AND family_id = p_family_id FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_found'); END IF;
    IF v_order.status = 'delivered' THEN RETURN jsonb_build_object('ok', true, 'replayed', true, 'orderId', v_order.id); END IF;
    IF v_order.status <> 'paid' THEN RETURN jsonb_build_object('ok', false, 'reason', 'status', 'status', v_order.status); END IF;

    v_credit_key := 'order-deliver:' || v_order.id;
    v_batch_key  := 'order-batch:' || v_order.id;

    IF v_order.order_type = 'topup' THEN
        PERFORM public.cb_credit_ensure_account(p_family_id);
        v_apply := public.cb_credit_apply(p_family_id, v_order.credit_amount, 0, v_credit_key,
            'topup', 'order_deliver', v_order.order_no, v_order.credit_amount, '', coalesce(v_order.platform, ''), NULL);
        IF v_apply->>'applied' = 'true' THEN
            INSERT INTO public.credit_batches (family_id, source, source_ledger_id, total_credit, remaining_credit, expires_at, status)
            VALUES (p_family_id, 'topup', (v_apply->>'ledger_id')::bigint, v_order.credit_amount, v_order.credit_amount,
                    CURRENT_TIMESTAMP + INTERVAL '24 months', 'active')
            ON CONFLICT DO NOTHING;
        END IF;
    ELSE
        SELECT * INTO v_plan FROM public.plans WHERE plan_code = v_order.sku_code;
        IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'plan_not_found'); END IF;
        PERFORM public.cb_credit_ensure_account(p_family_id);
        v_apply := public.cb_credit_apply(p_family_id, v_order.credit_amount, 0, v_credit_key,
            'grant', 'order_deliver', v_order.order_no, v_order.credit_amount, '', coalesce(v_order.platform, ''), NULL);
        IF v_apply->>'applied' = 'true' THEN
            INSERT INTO public.credit_batches (family_id, source, source_ledger_id, total_credit, remaining_credit, expires_at, status)
            VALUES (p_family_id, 'subscription_grant', (v_apply->>'ledger_id')::bigint, v_order.credit_amount, v_order.credit_amount,
                    CURRENT_TIMESTAMP + INTERVAL '90 days', 'active')
            ON CONFLICT DO NOTHING;
        END IF;
        INSERT INTO public.subscriptions (family_id, plan_code, status, period_start, period_end, credit_per_period, platform, auto_renew)
        VALUES (p_family_id, v_order.sku_code, 'active', p_period_start, p_period_end, v_plan.credit_per_period, coalesce(v_order.platform, ''), true)
        ON CONFLICT (family_id, plan_code, period_start) DO NOTHING;
    END IF;

    UPDATE public.orders SET status = 'delivered', delivered_at = CURRENT_TIMESTAMP
     WHERE id = v_order.id AND status = 'paid';
    GET DIAGNOSTICS v_updated = ROW_COUNT;
    IF v_updated = 1 THEN
        INSERT INTO public.audit_logs (family_id, actor_member_id, actor_role, action, resource_type, resource_id, result, reason)
        VALUES (p_family_id, coalesce(p_actor_member_id, 0), 'owner', 'order.deliver', 'order', v_order.id::varchar, 'success', '订单发货完成');
    END IF;
    RETURN jsonb_build_object('ok', v_updated = 1, 'replayed', false, 'orderId', v_order.id);
END;
$function$;

-- 退款：仅 delivered/paid 可转 refunded；按未消耗点数折算回收，写 refunds + 反向流水。
CREATE OR REPLACE FUNCTION public.cb_order_refund(
    p_family_id bigint, p_order_no varchar, p_amount_fen integer, p_platform_refund_no varchar,
    p_deduct_credit bigint, p_actor_member_id bigint
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_order public.orders%ROWTYPE; v_updated int; v_apply jsonb; v_refund_id bigint;
BEGIN
    SELECT * INTO v_order FROM public.orders WHERE order_no = p_order_no AND family_id = p_family_id FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_found'); END IF;
    IF v_order.status NOT IN ('paid', 'delivered') THEN
        RETURN jsonb_build_object('ok', false, 'reason', 'status', 'status', v_order.status);
    END IF;
    IF p_deduct_credit < 0 OR p_deduct_credit > v_order.credit_amount THEN
        RAISE EXCEPTION 'INVALID_REFUND_CREDIT';
    END IF;

    IF p_deduct_credit > 0 THEN
        PERFORM public.cb_credit_ensure_account(p_family_id);
        v_apply := public.cb_credit_apply(p_family_id, -p_deduct_credit, 0, 'order-refund:' || v_order.id,
            'adjust', 'order_refund', v_order.order_no, p_deduct_credit, '', coalesce(v_order.platform, ''), NULL);
    END IF;

    INSERT INTO public.refunds (order_id, family_id, amount_fen, platform_refund_no, status)
    VALUES (v_order.id, p_family_id, p_amount_fen, coalesce(p_platform_refund_no, ''), 'success')
    ON CONFLICT (order_id) DO NOTHING RETURNING id INTO v_refund_id;

    UPDATE public.orders SET status = 'refunded' WHERE id = v_order.id AND status IN ('paid', 'delivered');
    GET DIAGNOSTICS v_updated = ROW_COUNT;
    IF v_updated = 1 THEN
        INSERT INTO public.audit_logs (family_id, actor_member_id, actor_role, action, resource_type, resource_id, result, reason)
        VALUES (p_family_id, coalesce(p_actor_member_id, 0), 'owner', 'order.refund', 'order', v_order.id::varchar, 'success', '订单退款完成');
    END IF;
    RETURN jsonb_build_object('ok', v_updated = 1, 'replayed', v_refund_id IS NULL, 'orderId', v_order.id);
END;
$function$;

-- 补单扫描：列出 created 超过 p_before 的订单，供 orderReconcile 查单。
CREATE OR REPLACE FUNCTION public.cb_order_list_stale(p_before timestamptz, p_limit integer)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_items jsonb;
BEGIN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', id, 'orderNo', order_no, 'familyId', family_id, 'platform', platform,
        'platformOrderNo', platform_order_no, 'createdAt', created_at
    ) ORDER BY created_at), '[]'::jsonb)
    INTO v_items
    FROM (
        SELECT * FROM public.orders WHERE status = 'created' AND created_at < p_before
        ORDER BY created_at LIMIT greatest(1, least(p_limit, 200))
    ) stale;
    RETURN jsonb_build_object('items', v_items);
END;
$function$;

-- 超时关单：把 created 超过 p_before 的订单置 closed，返回关闭数量（无平台查单依赖）。
CREATE OR REPLACE FUNCTION public.cb_order_expire_stale(p_before timestamptz, p_limit integer)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_closed int;
BEGIN
    UPDATE public.orders SET status = 'closed'
     WHERE id IN (
        SELECT id FROM public.orders WHERE status = 'created' AND created_at < p_before
        ORDER BY created_at LIMIT greatest(1, least(p_limit, 200))
     );
    GET DIAGNOSTICS v_closed = ROW_COUNT;
    RETURN jsonb_build_object('closed', v_closed);
END;
$function$;

DO $auth$
DECLARE fn record;
BEGIN
    FOR fn IN SELECT proname, oidvectortypes(proargtypes) AS args FROM pg_proc
              WHERE pronamespace = 'public'::regnamespace
                AND proname IN ('cb_order_create','cb_order_mark_paid','cb_order_deliver','cb_order_refund','cb_order_list_stale','cb_order_expire_stale')
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION public.%I(%s) FROM PUBLIC, anon, authenticated', fn.proname, fn.args);
        EXECUTE format('GRANT EXECUTE ON FUNCTION public.%I(%s) TO service_role', fn.proname, fn.args);
    END LOOP;
END;
$auth$;
