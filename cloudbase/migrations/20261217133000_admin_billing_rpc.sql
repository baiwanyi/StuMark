-- S4 商业化与家长中心只读 RPC：套餐、积分包、订单、订阅、审计、AI 用量与家庭选项。
-- 依据 docs/小程序开发方案.md 的 S4 任务，支付下单/回调/发货不在本迁移范围（需平台凭据与验签）。
-- 关键不变量：全部查询强制 family_id 过滤，越权返回空集合而非报错；只授 service_role；
-- 只做加法且幂等，不修改历史行。

-- 生效套餐列表：免费版与在售套餐，按价格升序。
CREATE OR REPLACE FUNCTION public.cb_billing_plans()
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_items jsonb;
BEGIN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'planCode', plan_code, 'title', title, 'priceFen', price_fen,
        'creditPerPeriod', credit_per_period, 'periodMonths', period_months
    ) ORDER BY price_fen, plan_code), '[]'::jsonb)
    INTO v_items FROM public.plans WHERE status = 'active';
    RETURN jsonb_build_object('items', v_items);
END;
$function$;

-- 生效积分包列表：按价格升序。
CREATE OR REPLACE FUNCTION public.cb_billing_packs()
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_items jsonb;
BEGIN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'skuCode', sku_code, 'title', title,
        'creditAmount', credit_amount, 'priceFen', price_fen
    ) ORDER BY price_fen, sku_code), '[]'::jsonb)
    INTO v_items FROM public.credit_packs WHERE status = 'active';
    RETURN jsonb_build_object('items', v_items);
END;
$function$;

-- 订单列表：按家庭过滤，可按状态筛选，分页。
CREATE OR REPLACE FUNCTION public.cb_billing_orders(
    p_family_id bigint, p_status varchar, p_limit int, p_offset int
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_items jsonb; v_total bigint;
BEGIN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', o.id, 'orderNo', o.order_no, 'orderType', o.order_type,
        'skuCode', o.sku_code, 'amountFen', o.amount_fen,
        'creditAmount', o.credit_amount, 'status', o.status,
        'platform', o.platform, 'createdAt', o.created_at
    ) ORDER BY o.created_at DESC), '[]'::jsonb), COUNT(*)
    INTO v_items, v_total
    FROM (
        SELECT * FROM public.orders
        WHERE family_id = p_family_id AND (p_status = '' OR status = p_status)
        ORDER BY created_at DESC LIMIT p_limit OFFSET p_offset
    ) o;
    RETURN jsonb_build_object('items', v_items, 'total', v_total);
END;
$function$;

-- 当前订阅：按家庭取最近一条，含套餐快照与有效期。
CREATE OR REPLACE FUNCTION public.cb_billing_subscription(p_family_id bigint)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_sub public.subscriptions%ROWTYPE;
BEGIN
    SELECT * INTO v_sub FROM public.subscriptions
    WHERE family_id = p_family_id
    ORDER BY created_at DESC LIMIT 1;
    IF NOT FOUND THEN RETURN jsonb_build_object('found', false); END IF;
    RETURN jsonb_build_object('found', true, 'subscription', jsonb_build_object(
        'id', v_sub.id, 'planCode', v_sub.plan_code, 'status', v_sub.status,
        'periodStart', v_sub.period_start, 'periodEnd', v_sub.period_end,
        'creditPerPeriod', v_sub.credit_per_period, 'autoRenew', v_sub.auto_renew,
        'platform', v_sub.platform
    ));
END;
$function$;

-- 审计日志列表：按家庭过滤，分页倒序。
CREATE OR REPLACE FUNCTION public.cb_admin_audit_list(
    p_family_id bigint, p_limit int, p_offset int
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_items jsonb; v_total bigint;
BEGIN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', a.id, 'action', a.action, 'resourceType', a.resource_type,
        'resourceId', a.resource_id, 'result', a.result, 'reason', a.reason,
        'actorRole', a.actor_role, 'createdAt', a.created_at
    ) ORDER BY a.created_at DESC), '[]'::jsonb), COUNT(*)
    INTO v_items, v_total
    FROM (
        SELECT * FROM public.audit_logs WHERE family_id = p_family_id
        ORDER BY created_at DESC LIMIT p_limit OFFSET p_offset
    ) a;
    RETURN jsonb_build_object('items', v_items, 'total', v_total);
END;
$function$;

-- AI 用量汇总：按 project 分组统计调用次数与 Token，按家庭过滤。
CREATE OR REPLACE FUNCTION public.cb_admin_ai_usage(p_family_id bigint)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_items jsonb;
BEGIN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'project', project, 'calls', calls,
        'promptTokens', prompt_tokens, 'completionTokens', completion_tokens,
        'totalTokens', total_tokens
    ) ORDER BY calls DESC), '[]'::jsonb)
    INTO v_items
    FROM (
        SELECT project, COUNT(*)::bigint AS calls,
               SUM(prompt_tokens)::bigint AS prompt_tokens,
               SUM(completion_tokens)::bigint AS completion_tokens,
               SUM(total_tokens)::bigint AS total_tokens
        FROM public.ai_usage_logs WHERE family_id = p_family_id
        GROUP BY project
    ) s;
    RETURN jsonb_build_object('items', v_items);
END;
$function$;

-- 家庭选项列表：按家庭过滤，可按 category 筛选，值以 jsonb 原样返回。
CREATE OR REPLACE FUNCTION public.cb_admin_options_list(
    p_family_id bigint, p_category varchar
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_items jsonb;
BEGIN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', o.id, 'category', o.category, 'key', o.key,
        'value', o.value, 'updatedAt', o.updated_at
    ) ORDER BY o.category, o.key), '[]'::jsonb)
    INTO v_items
    FROM public.options o
    WHERE o.family_id = p_family_id AND (p_category = '' OR o.category = p_category);
    RETURN jsonb_build_object('items', v_items);
END;
$function$;

-- 孩子档案停启：家长操作，仅本家庭档案，状态限制为 active/archived。
CREATE OR REPLACE FUNCTION public.cb_admin_child_status(
    p_family_id bigint, p_child_id bigint, p_status varchar
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
BEGIN
    UPDATE public.child_profiles SET status = p_status
    WHERE id = p_child_id AND family_id = p_family_id AND p_status IN ('active', 'archived');
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false); END IF;
    RETURN jsonb_build_object('ok', true);
END;
$function$;

-- 统一授权：仅 service_role。
DO $auth$
DECLARE fn record;
BEGIN
    FOR fn IN SELECT proname, oidvectortypes(proargtypes) AS args FROM pg_proc
              WHERE pronamespace = 'public'::regnamespace
                AND proname IN (
                    'cb_billing_plans', 'cb_billing_packs', 'cb_billing_orders',
                    'cb_billing_subscription', 'cb_admin_audit_list',
                    'cb_admin_ai_usage', 'cb_admin_options_list', 'cb_admin_child_status'
                )
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION public.%I(%s) FROM PUBLIC, anon, authenticated', fn.proname, fn.args);
        EXECUTE format('GRANT EXECUTE ON FUNCTION public.%I(%s) TO service_role', fn.proname, fn.args);
    END LOOP;
END;
$auth$;
