-- S4 隐私行权 RPC：数据导出、同意查询/撤回、业务数据删除与账号注销。
-- 依据 docs/privacy-policy.md A4/A5 的承诺，导出字段排除凭据与登录标识，删除保留匿名化审计留痕。
-- 关键不变量：全部操作强制 family_id 过滤；账号注销同时清理身份与全部业务表；只授 service_role；
-- 只做加法且幂等，不修改历史行结构。

-- 数据导出：按表分组返回本家庭数据，排除凭据字段；无此家庭返回 found=false。
CREATE OR REPLACE FUNCTION public.cb_privacy_export(p_family_id bigint)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_data jsonb;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.families WHERE id = p_family_id) THEN
        RETURN jsonb_build_object('found', false);
    END IF;
    SELECT jsonb_build_object(
        'family', COALESCE((
            SELECT jsonb_agg(to_jsonb(f) - 'owner_member_id' - 'privacy_version')
            FROM public.families f WHERE f.id = p_family_id
        ), '[]'::jsonb),
        'members', COALESCE((
            SELECT jsonb_agg(to_jsonb(m) - 'openid' - 'unionid' - 'pin_hash' - 'pin_fail_count' - 'pin_locked_until')
            FROM public.members m WHERE m.family_id = p_family_id
        ), '[]'::jsonb),
        'children', COALESCE((
            SELECT jsonb_agg(to_jsonb(c)) FROM public.child_profiles c WHERE c.family_id = p_family_id
        ), '[]'::jsonb),
        'bindings', COALESCE((
            SELECT jsonb_agg(to_jsonb(b)) FROM public.member_child_bindings b
            WHERE b.member_id IN (SELECT id FROM public.members WHERE family_id = p_family_id)
               OR b.child_profile_id IN (SELECT id FROM public.child_profiles WHERE family_id = p_family_id)
        ), '[]'::jsonb),
        'consents', COALESCE((
            SELECT jsonb_agg(to_jsonb(c)) FROM public.consent_records c WHERE c.family_id = p_family_id
        ), '[]'::jsonb),
        'tasks', COALESCE((
            SELECT jsonb_agg(to_jsonb(t)) FROM public.tasks t WHERE t.family_id = p_family_id
        ), '[]'::jsonb),
        'submissions', COALESCE((
            SELECT jsonb_agg(to_jsonb(s)) FROM public.submissions s WHERE s.family_id = p_family_id
        ), '[]'::jsonb),
        'aiScoreLogs', COALESCE((
            SELECT jsonb_agg(to_jsonb(a)) FROM public.ai_score_logs a WHERE a.family_id = p_family_id
        ), '[]'::jsonb),
        'pointRecords', COALESCE((
            SELECT jsonb_agg(to_jsonb(p)) FROM public.point_records p WHERE p.family_id = p_family_id
        ), '[]'::jsonb),
        'exchanges', COALESCE((
            SELECT jsonb_agg(to_jsonb(e)) FROM public.exchanges e WHERE e.family_id = p_family_id
        ), '[]'::jsonb),
        'advances', COALESCE((
            SELECT jsonb_agg(to_jsonb(a)) FROM public.point_advances a WHERE a.family_id = p_family_id
        ), '[]'::jsonb),
        'monthSummary', COALESCE((
            SELECT jsonb_agg(to_jsonb(m)) FROM public.month_summary m WHERE m.family_id = p_family_id
        ), '[]'::jsonb),
        'options', COALESCE((
            SELECT jsonb_agg(to_jsonb(o)) FROM public.options o WHERE o.family_id = p_family_id
        ), '[]'::jsonb),
        'aiUsageLogs', COALESCE((
            SELECT jsonb_agg(to_jsonb(a)) FROM public.ai_usage_logs a WHERE a.family_id = p_family_id
        ), '[]'::jsonb),
        'taskConversations', COALESCE((
            SELECT jsonb_agg(to_jsonb(c)) FROM public.task_conversations c WHERE c.family_id = p_family_id
        ), '[]'::jsonb),
        'taskMessages', COALESCE((
            SELECT jsonb_agg(to_jsonb(m)) FROM public.task_messages m WHERE m.family_id = p_family_id
        ), '[]'::jsonb),
        'creditAccounts', COALESCE((
            SELECT jsonb_agg(to_jsonb(a)) FROM public.credit_accounts a WHERE a.family_id = p_family_id
        ), '[]'::jsonb),
        'creditLedger', COALESCE((
            SELECT jsonb_agg(to_jsonb(l)) FROM public.credit_ledger l WHERE l.family_id = p_family_id
        ), '[]'::jsonb),
        'creditBatches', COALESCE((
            SELECT jsonb_agg(to_jsonb(b)) FROM public.credit_batches b WHERE b.family_id = p_family_id
        ), '[]'::jsonb),
        'subscriptions', COALESCE((
            SELECT jsonb_agg(to_jsonb(s)) FROM public.subscriptions s WHERE s.family_id = p_family_id
        ), '[]'::jsonb),
        'orders', COALESCE((
            SELECT jsonb_agg(to_jsonb(o)) FROM public.orders o WHERE o.family_id = p_family_id
        ), '[]'::jsonb),
        'refunds', COALESCE((
            SELECT jsonb_agg(to_jsonb(r)) FROM public.refunds r WHERE r.family_id = p_family_id
        ), '[]'::jsonb),
        'aiTasks', COALESCE((
            SELECT jsonb_agg(to_jsonb(a)) FROM public.ai_tasks a WHERE a.family_id = p_family_id
        ), '[]'::jsonb),
        'weeklyReports', COALESCE((
            SELECT jsonb_agg(to_jsonb(w)) FROM public.weekly_reports w WHERE w.family_id = p_family_id
        ), '[]'::jsonb),
        'weeklyConversations', COALESCE((
            SELECT jsonb_agg(to_jsonb(c)) FROM public.weekly_conversations c WHERE c.family_id = p_family_id
        ), '[]'::jsonb),
        'weeklyMessages', COALESCE((
            SELECT jsonb_agg(to_jsonb(m)) FROM public.weekly_messages m WHERE m.family_id = p_family_id
        ), '[]'::jsonb),
        'lessons', COALESCE((
            SELECT jsonb_agg(to_jsonb(l)) FROM public.stumark_lessons l WHERE l.family_id = p_family_id
        ), '[]'::jsonb),
        'previews', COALESCE((
            SELECT jsonb_agg(to_jsonb(p)) FROM public.stumark_previews p WHERE p.family_id = p_family_id
        ), '[]'::jsonb),
        'notes', COALESCE((
            SELECT jsonb_agg(to_jsonb(n)) FROM public.stumark_notes n WHERE n.family_id = p_family_id
        ), '[]'::jsonb),
        'previewQuizzes', COALESCE((
            SELECT jsonb_agg(to_jsonb(q)) FROM public.stumark_preview_quiz q WHERE q.family_id = p_family_id
        ), '[]'::jsonb),
        'quizzes', COALESCE((
            SELECT jsonb_agg(to_jsonb(q)) FROM public.stumark_quiz q WHERE q.family_id = p_family_id
        ), '[]'::jsonb),
        'libraryDocs', COALESCE((
            SELECT jsonb_agg(to_jsonb(d)) FROM public.library_docs d WHERE d.family_id = p_family_id
        ), '[]'::jsonb),
        'libraryItems', COALESCE((
            SELECT jsonb_agg(to_jsonb(i)) FROM public.library_items i WHERE i.family_id = p_family_id
        ), '[]'::jsonb),
        'handwritingCorpus', COALESCE((
            SELECT jsonb_agg(to_jsonb(h)) FROM public.handwriting_corpus h WHERE h.family_id = p_family_id
        ), '[]'::jsonb),
        'auditLogs', COALESCE((
            SELECT jsonb_agg(to_jsonb(a)) FROM public.audit_logs a WHERE a.family_id = p_family_id
        ), '[]'::jsonb)
    ) INTO v_data;
    RETURN jsonb_build_object('found', true, 'data', v_data);
END;
$function$;

-- 同意状态：每种 consent_type 取最新一条，供同意管理展示与撤回判断。
CREATE OR REPLACE FUNCTION public.cb_privacy_consent_list(p_family_id bigint)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_items jsonb;
BEGIN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', id, 'consentType', consent_type, 'policyVersion', policy_version,
        'action', action, 'childProfileId', child_profile_id, 'createdAt', created_at
    ) ORDER BY id DESC), '[]'::jsonb)
    INTO v_items
    FROM (
        SELECT DISTINCT ON (consent_type) *
        FROM public.consent_records
        WHERE family_id = p_family_id
        ORDER BY consent_type, id DESC
    ) c;
    RETURN jsonb_build_object('items', v_items);
END;
$function$;

-- 撤回同意：仅接受已定义的同意类型，操作者须属于本家庭；追加 withdraw 留痕，不改写历史。
CREATE OR REPLACE FUNCTION public.cb_privacy_consent_withdraw(
    p_family_id bigint, p_member_id bigint, p_consent_type varchar, p_policy_version varchar
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.members WHERE id = p_member_id AND family_id = p_family_id) THEN
        RETURN jsonb_build_object('ok', false);
    END IF;
    IF p_consent_type NOT IN ('privacy_policy', 'children_rules', 'ai_processing', 'wechat_child_login') THEN
        RETURN jsonb_build_object('ok', false);
    END IF;
    INSERT INTO public.consent_records (
        family_id, consenter_member_id, consent_type, policy_version, scope, action, source
    ) VALUES (
        p_family_id, p_member_id, p_consent_type, p_policy_version, '', 'withdraw', 'privacy_center'
    );
    RETURN jsonb_build_object('ok', true);
END;
$function$;

-- 删除与注销：mode=data 只清业务数据保留账号；mode=account 连身份与家庭一并清理；
-- 审计留痕匿名化（actor_member_id=0），家庭 ID 保留用于对账追溯。
CREATE OR REPLACE FUNCTION public.cb_privacy_delete(
    p_family_id bigint, p_mode varchar, p_actor_role varchar
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE
    v_tables text[] := ARRAY[
        'task_messages', 'task_conversations', 'submissions', 'ai_score_logs',
        'point_records', 'exchanges', 'point_advances', 'month_summary', 'options',
        'ai_usage_logs', 'tasks', 'ai_tasks', 'weekly_messages', 'weekly_conversations',
        'weekly_reports', 'stumark_quiz', 'stumark_preview_quiz', 'stumark_notes',
        'stumark_previews', 'stumark_lessons', 'library_items', 'library_docs',
        'handwriting_corpus', 'credit_ledger', 'credit_batches', 'credit_accounts',
        'refunds', 'orders', 'subscriptions'
    ];
    v_identity_tables text[] := ARRAY[
        'sessions', 'consent_records', 'invitations', 'family_codes', 'members',
        'child_profiles', 'audit_logs'
    ];
    v_table text;
    v_action varchar(64);
BEGIN
    IF p_mode NOT IN ('data', 'account') THEN
        RETURN jsonb_build_object('ok', false);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.families WHERE id = p_family_id) THEN
        RETURN jsonb_build_object('ok', false);
    END IF;

    FOREACH v_table IN ARRAY v_tables LOOP
        EXECUTE format('DELETE FROM public.%I WHERE family_id = $1', v_table) USING p_family_id;
    END LOOP;

    IF p_mode = 'account' THEN
        DELETE FROM public.member_child_bindings
        WHERE member_id IN (SELECT id FROM public.members WHERE family_id = p_family_id)
           OR child_profile_id IN (SELECT id FROM public.child_profiles WHERE family_id = p_family_id);
        FOREACH v_table IN ARRAY v_identity_tables LOOP
            EXECUTE format('DELETE FROM public.%I WHERE family_id = $1', v_table) USING p_family_id;
        END LOOP;
        DELETE FROM public.families WHERE id = p_family_id;
        v_action := 'privacy_account_delete';
    ELSE
        v_action := 'privacy_data_delete';
    END IF;

    INSERT INTO public.audit_logs (
        family_id, actor_member_id, actor_role, action, resource_type, resource_id, result, reason
    ) VALUES (
        p_family_id, 0, p_actor_role, v_action, 'family', p_family_id::varchar, 'success',
        CASE WHEN p_mode = 'account' THEN '账号注销，业务与身份数据已清理' ELSE '业务数据已删除，账号保留' END
    );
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
                    'cb_privacy_export', 'cb_privacy_consent_list',
                    'cb_privacy_consent_withdraw', 'cb_privacy_delete'
                )
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION public.%I(%s) FROM PUBLIC, anon, authenticated', fn.proname, fn.args);
        EXECUTE format('GRANT EXECUTE ON FUNCTION public.%I(%s) TO service_role', fn.proname, fn.args);
    END LOOP;
END;
$auth$;
