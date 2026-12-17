-- 定时任务 RPC：月结、点数批次过期与账务对账，供 jobs 云函数经 PostgREST 调用。
-- 全部只由 service_role 执行；批处理在数据库端一次事务内完成，重复执行靠唯一键与幂等键天然安全。
-- 月结按 (child_id, month) 唯一约束 upsert；过期写反向流水不删批次；对账只读并返回差异数。

-- 月结：按上个月积分流水汇总，为每个孩子 upsert 月汇总（基准分取系统配置默认值 500）。
CREATE OR REPLACE FUNCTION public.cb_jobs_month_settle(p_month text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_child record;
    v_earn integer;
    v_deduct integer;
    v_base integer := 500;
    v_processed integer := 0;
BEGIN
    FOR v_child IN SELECT id, family_id FROM public.child_profiles WHERE status = 'active' LOOP
        SELECT
            COALESCE(sum(CASE WHEN amount > 0 THEN amount ELSE 0 END), 0),
            COALESCE(sum(CASE WHEN amount < 0 THEN -amount ELSE 0 END), 0)
        INTO v_earn, v_deduct
        FROM public.point_records
        WHERE family_id = v_child.family_id AND child_id = v_child.id
          AND to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM') = p_month;

        INSERT INTO public.month_summary (family_id, child_id, month, base_points, total_earn, total_deduct, balance)
        VALUES (v_child.family_id, v_child.id, p_month, v_base, v_earn, v_deduct, GREATEST(0, v_base + v_earn - v_deduct))
        ON CONFLICT (child_id, month) DO UPDATE
        SET total_earn = EXCLUDED.total_earn,
            total_deduct = EXCLUDED.total_deduct,
            balance = EXCLUDED.balance;
        v_processed := v_processed + 1;
    END LOOP;
    RETURN jsonb_build_object('processed', v_processed, 'month', p_month);
END;
$function$;

-- 点数批次过期：扫描已过期且仍有剩余的批次，写 expire 流水并标记批次 expired。
CREATE OR REPLACE FUNCTION public.cb_jobs_credit_expire(p_limit integer, p_now timestamptz)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_batch record;
    v_processed integer := 0;
BEGIN
    FOR v_batch IN
        SELECT * FROM public.credit_batches
        WHERE status = 'active' AND expires_at <= p_now AND remaining_credit > 0
        ORDER BY expires_at, id
        LIMIT p_limit
    LOOP
        PERFORM public.cb_credit_apply(
            v_batch.family_id, -v_batch.remaining_credit, 0,
            'expire:' || v_batch.id::text, 'expire', 'batch_expire', v_batch.id::text,
            v_batch.remaining_credit, '', '', v_batch.id
        );
        UPDATE public.credit_batches SET status = 'expired', remaining_credit = 0 WHERE id = v_batch.id;
        v_processed := v_processed + 1;
    END LOOP;
    RETURN jsonb_build_object('processed', v_processed);
END;
$function$;

-- 账务对账：校验每个账户 balance >= 0 且 frozen >= 0（数据库约束已保证），返回异常账户数。
CREATE OR REPLACE FUNCTION public.cb_jobs_credit_reconcile()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_bad integer;
BEGIN
    SELECT count(*) INTO v_bad FROM public.credit_accounts
    WHERE balance < 0 OR frozen < 0;
    RETURN jsonb_build_object('anomalies', v_bad);
END;
$function$;

REVOKE ALL ON FUNCTION public.cb_jobs_month_settle(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cb_jobs_credit_expire(integer, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cb_jobs_credit_reconcile() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cb_jobs_month_settle(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.cb_jobs_credit_expire(integer, timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.cb_jobs_credit_reconcile() TO service_role;
