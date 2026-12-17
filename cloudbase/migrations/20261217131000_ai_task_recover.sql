-- S3 AI 任务兜底：超时 running 任务的回收与终态退点。
-- 依据 docs/小程序开发方案.md 第 5.2 节，aiTaskRecover 每 5 分钟扫描租约过期的 running 任务。
-- 关键不变量：未达重试上限回 pending 供 worker 再领取；达上限置 failed 并按 creditCost 退点；
-- 退点幂等键绑定任务 ID，重复执行不重复退款；只授 service_role。

-- 回收超时任务：批量取回租约过期的 running 任务。
-- p_stale_before 为截止时间（ISO 字符串），p_limit 控制单批处理量。
CREATE OR REPLACE FUNCTION public.cb_ai_task_recover_stale(
    p_stale_before timestamptz, p_limit int
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_items jsonb; v_count int;
BEGIN
    WITH stale AS (
        SELECT id FROM public.ai_tasks
        WHERE status = 'running' AND lease_until IS NOT NULL AND lease_until < p_stale_before
        ORDER BY lease_until LIMIT p_limit
        FOR UPDATE SKIP LOCKED
    ), updated AS (
        UPDATE public.ai_tasks
        SET status = CASE WHEN attempts < max_attempts THEN 'pending' ELSE 'failed' END,
            lease_until = NULL,
            last_error = CASE WHEN attempts < max_attempts THEN last_error ELSE '任务超时，已终止' END,
            updated_at = CURRENT_TIMESTAMP
        WHERE id IN (SELECT id FROM stale)
        RETURNING id, status, attempts, max_attempts, family_id, task_type, payload
    )
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', id, 'status', status, 'attempts', attempts, 'maxAttempts', max_attempts,
        'familyId', family_id, 'taskType', task_type, 'payload', payload
    )), '[]'::jsonb), COUNT(*)::int
    INTO v_items, v_count
    FROM updated;
    RETURN jsonb_build_object('items', v_items, 'count', v_count);
END;
$function$;

-- 兜底退点：按任务 ID 幂等退回预扣点数（balance+cost/frozen-cost）。
CREATE OR REPLACE FUNCTION public.cb_ai_task_recover_refund(
    p_family_id bigint, p_task_id bigint, p_cost bigint
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_balance bigint; v_frozen bigint; v_id bigint;
BEGIN
    SELECT id INTO v_id FROM public.credit_ledger
    WHERE idempotency_key = 'recover-refund:' || p_task_id::text;
    IF v_id IS NOT NULL THEN
        RETURN jsonb_build_object('refunded', false, 'reason', 'idempotent');
    END IF;
    SELECT balance, frozen INTO v_balance, v_frozen FROM public.credit_accounts
    WHERE family_id = p_family_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('refunded', false, 'reason', 'no_account');
    END IF;
    UPDATE public.credit_accounts
    SET balance = balance + p_cost, frozen = GREATEST(frozen - p_cost, 0), version = version + 1
    WHERE family_id = p_family_id;
    INSERT INTO public.credit_ledger (
        family_id, direction, amount, balance_after, frozen_after, biz_type, biz_id,
        idempotency_key, platform, price_list_version, batch_id
    ) VALUES (
        p_family_id, 'refund', p_cost, v_balance + p_cost, GREATEST(v_frozen - p_cost, 0),
        'ai_task_recover_refund', p_task_id::text,
        'recover-refund:' || p_task_id::text, '', '', NULL
    ) RETURNING id INTO v_id;
    RETURN jsonb_build_object('refunded', true, 'ledgerId', v_id);
END;
$function$;

-- 统一授权：仅 service_role。
DO $auth$
DECLARE fn record;
BEGIN
    FOR fn IN SELECT proname, oidvectortypes(proargtypes) AS args FROM pg_proc
              WHERE pronamespace = 'public'::regnamespace
                AND proname IN ('cb_ai_task_recover_stale', 'cb_ai_task_recover_refund')
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION public.%I(%s) FROM PUBLIC, anon, authenticated', fn.proname, fn.args);
        EXECUTE format('GRANT EXECUTE ON FUNCTION public.%I(%s) TO service_role', fn.proname, fn.args);
    END LOOP;
END;
$auth$;
