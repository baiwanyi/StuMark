-- S4 订阅发放与状态流转 RPC：按当前周期给 active/grace 订阅发放点数，并把到期订阅收敛为 expired。
-- 依据 docs/credit-ledger-design.md 4.2/5 与 docs/credit-terms.md A5：每期发 credit_per_period，
-- 批次自发放起 90 天有效；幂等键 grant:<familyId>:<planCode>:<period> 与 last_granted_period 双保险。
-- 关键不变量：发放经 cb_credit_apply 原子入账并携 ledger_id 建批次；状态流转与发放在同一可重跑 RPC 内；
-- 只授 service_role，按订阅自身 family 归属；结转（上期余额 50% 上限）需真实订阅数据后单独实现。

-- 订阅到期收敛：period_end 已过的 active/grace 置 expired，重跑幂等。
CREATE OR REPLACE FUNCTION public.cb_jobs_subscription_expire(p_now timestamptz)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_expired integer := 0;
BEGIN
    UPDATE public.subscriptions
    SET status = 'expired'
    WHERE status IN ('active', 'grace') AND period_end < p_now;
    GET DIAGNOSTICS v_expired = ROW_COUNT;
    RETURN jsonb_build_object('expired', v_expired);
END;
$function$;

-- 月度发放：扫描未发当期的有效订阅，原子入账并建 90 天批次，回写 last_granted_period；重复执行不重复发放。
CREATE OR REPLACE FUNCTION public.cb_jobs_subscription_grant(
    p_period text, p_now timestamptz, p_limit integer
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE
    v_sub record;
    v_applied jsonb;
    v_ledger_id bigint;
    v_granted integer := 0;
BEGIN
    FOR v_sub IN
        SELECT * FROM public.subscriptions
        WHERE status IN ('active', 'grace')
          AND last_granted_period IS DISTINCT FROM p_period
          AND period_end >= p_now
          AND credit_per_period > 0
        ORDER BY id
        LIMIT p_limit
    LOOP
        PERFORM public.cb_credit_ensure_account(v_sub.family_id);
        v_applied := public.cb_credit_apply(
            v_sub.family_id, v_sub.credit_per_period, 0,
            'grant:' || v_sub.family_id::text || ':' || v_sub.plan_code || ':' || p_period,
            'grant', 'subscription_grant', v_sub.id::text,
            v_sub.credit_per_period, '', v_sub.platform, NULL
        );
        v_ledger_id := (v_applied ->> 'ledger_id')::bigint;

        INSERT INTO public.credit_batches (
            family_id, source, source_ledger_id, total_credit, remaining_credit,
            expires_at, status
        ) VALUES (
            v_sub.family_id, 'subscription_grant', v_ledger_id,
            v_sub.credit_per_period, v_sub.credit_per_period,
            p_now + interval '90 days', 'active'
        );

        UPDATE public.subscriptions SET last_granted_period = p_period WHERE id = v_sub.id;
        v_granted := v_granted + 1;
    END LOOP;
    RETURN jsonb_build_object('granted', v_granted, 'period', p_period);
END;
$function$;

-- 统一授权：仅 service_role。
DO $auth$
DECLARE fn record;
BEGIN
    FOR fn IN SELECT proname, oidvectortypes(proargtypes) AS args FROM pg_proc
              WHERE pronamespace = 'public'::regnamespace
                AND proname IN ('cb_jobs_subscription_expire', 'cb_jobs_subscription_grant')
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION public.%I(%s) FROM PUBLIC, anon, authenticated', fn.proname, fn.args);
        EXECUTE format('GRANT EXECUTE ON FUNCTION public.%I(%s) TO service_role', fn.proname, fn.args);
    END LOOP;
END;
$auth$;
