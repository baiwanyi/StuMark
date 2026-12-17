-- S3 作业域 RPC：作业创建/查询/提交、AI 评分回写与作业对话。
-- 依据 docs/小程序开发方案.md 的 S3 业务闭环，全部走参数化 RPC，强制 family_id + child_id 双条件隔离。
-- 关键不变量：所有写入带幂等键；评分回写只由 worker 针对已提交作业执行且积分入账同事务完成；
-- 只追加不删除，越权一律返回空结果而非报错，避免泄露资源是否存在。

-- 作业学科列与提交幂等列：与前端布置表单对齐，作为 S3 加法列。
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS subject VARCHAR(32) NOT NULL DEFAULT '';
ALTER TABLE public.submissions ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(191) UNIQUE;

-- 创建作业：家长布置或孩子自建，返回新作业 ID。
CREATE OR REPLACE FUNCTION public.cb_task_create(
    p_family_id bigint, p_child_id bigint, p_title varchar, p_type varchar,
    p_subject varchar, p_created_by bigint
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_id bigint;
BEGIN
    INSERT INTO public.tasks (family_id, child_id, title, type, subject, created_by)
    VALUES (p_family_id, p_child_id, p_title, p_type, p_subject, p_created_by)
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('taskId', v_id);
END;
$function$;

-- 作业列表：按家庭+孩子过滤，可按状态筛选，返回概要与总数。
CREATE OR REPLACE FUNCTION public.cb_task_list(
    p_family_id bigint, p_child_id bigint, p_limit int, p_offset int, p_status varchar
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_items jsonb; v_total bigint;
BEGIN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', t.id, 'title', t.title, 'type', t.type, 'subject', t.subject,
        'status', t.status, 'createdAt', t.created_at
    ) ORDER BY t.created_at DESC), '[]'::jsonb), COUNT(*)
    INTO v_items, v_total
    FROM (
        SELECT * FROM public.tasks
        WHERE family_id = p_family_id AND child_id = p_child_id
          AND (p_status = '' OR status = p_status)
        ORDER BY created_at DESC LIMIT p_limit OFFSET p_offset
    ) t;
    RETURN jsonb_build_object('items', v_items, 'total', v_total);
END;
$function$;

-- 作业详情：返回作业本体与最新提交（含评分），越权返回 found=false。
CREATE OR REPLACE FUNCTION public.cb_task_get(
    p_family_id bigint, p_child_id bigint, p_task_id bigint
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_task public.tasks%ROWTYPE; v_sub jsonb;
BEGIN
    SELECT * INTO v_task FROM public.tasks
    WHERE id = p_task_id AND family_id = p_family_id AND child_id = p_child_id;
    IF NOT FOUND THEN RETURN jsonb_build_object('found', false); END IF;
    SELECT jsonb_build_object(
        'id', s.id, 'content', s.content, 'grade', s.grade,
        'aiScore', s.ai_score, 'scoredAt', s.scored_at, 'createdAt', s.created_at
    ) INTO v_sub
    FROM public.submissions s
    WHERE s.task_id = p_task_id AND s.family_id = p_family_id AND s.child_id = p_child_id
    ORDER BY s.created_at DESC LIMIT 1;
    RETURN jsonb_build_object(
        'found', true,
        'task', jsonb_build_object(
            'id', v_task.id, 'title', v_task.title, 'type', v_task.type,
            'subject', v_task.subject, 'status', v_task.status, 'createdAt', v_task.created_at
        ),
        'submission', COALESCE(v_sub, 'null'::jsonb)
    );
END;
$function$;

-- 提交作业：仅 pending 作业可提交，幂等键防重；提交后作业状态转 submitted。
CREATE OR REPLACE FUNCTION public.cb_task_submit(
    p_family_id bigint, p_child_id bigint, p_task_id bigint,
    p_content text, p_idempotency_key text
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_existing bigint; v_task_status text; v_id bigint;
BEGIN
    SELECT id INTO v_existing FROM public.submissions WHERE idempotency_key = p_idempotency_key;
    IF v_existing IS NOT NULL THEN
        RETURN jsonb_build_object('submissionId', v_existing, 'replayed', true);
    END IF;
    SELECT status INTO v_task_status FROM public.tasks
    WHERE id = p_task_id AND family_id = p_family_id AND child_id = p_child_id;
    IF v_task_status IS NULL OR v_task_status <> 'pending' THEN
        RETURN jsonb_build_object('submissionId', null, 'replayed', false, 'rejected', true);
    END IF;
    INSERT INTO public.submissions (family_id, child_id, task_id, content, idempotency_key)
    VALUES (p_family_id, p_child_id, p_task_id, p_content, p_idempotency_key)
    RETURNING id INTO v_id;
    UPDATE public.tasks SET status = 'submitted' WHERE id = p_task_id;
    RETURN jsonb_build_object('submissionId', v_id, 'replayed', false, 'rejected', false);
END;
$function$;

-- 评分回写：worker 专用，校验任务归属与 submitted 状态，写评分日志并按传入积分入账，同事务转 graded。
-- p_point_amount<=0 表示不入账（如配置关闭奖励）；幂等由 submissions.scored_at 非空保证。
CREATE OR REPLACE FUNCTION public.cb_task_set_grade(
    p_family_id bigint, p_task_id bigint, p_submission_id bigint,
    p_grade varchar, p_ai_score int, p_content text,
    p_point_amount int, p_point_idempotency_key text
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_child_id bigint; v_scored_at timestamptz; v_task_status text;
BEGIN
    SELECT child_id, status INTO v_child_id, v_task_status FROM public.tasks
    WHERE id = p_task_id AND family_id = p_family_id;
    IF NOT FOUND OR v_task_status <> 'submitted' THEN
        RETURN jsonb_build_object('ok', false);
    END IF;
    SELECT scored_at INTO v_scored_at FROM public.submissions
    WHERE id = p_submission_id AND task_id = p_task_id AND family_id = p_family_id;
    IF NOT FOUND OR v_scored_at IS NOT NULL THEN
        RETURN jsonb_build_object('ok', false);
    END IF;
    UPDATE public.submissions SET grade = p_grade, ai_score = p_ai_score, scored_at = CURRENT_TIMESTAMP
    WHERE id = p_submission_id;
    INSERT INTO public.ai_score_logs (family_id, child_id, task_id, submission_id, content, grade, ai_score)
    VALUES (p_family_id, v_child_id, p_task_id, p_submission_id, p_content, p_grade, p_ai_score);
    IF p_point_amount > 0 THEN
        INSERT INTO public.point_records (family_id, child_id, type, amount, reason, rule_name, related_id, related_type, idempotency_key)
        VALUES (p_family_id, v_child_id, 'task_reward', p_point_amount, 'AI 评分奖励', 'ai_score', p_task_id, 'task', p_point_idempotency_key)
        ON CONFLICT (idempotency_key) DO NOTHING;
    END IF;
    UPDATE public.tasks SET status = 'graded' WHERE id = p_task_id;
    RETURN jsonb_build_object('ok', true, 'childId', v_child_id);
END;
$function$;

-- 作业对话消息追加：按会话聚合，role 限定 user/assistant。
CREATE OR REPLACE FUNCTION public.cb_task_message_add(
    p_family_id bigint, p_child_id bigint, p_task_id bigint, p_role varchar, p_content text
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_conversation_id bigint; v_id bigint;
BEGIN
    SELECT id INTO v_conversation_id FROM public.task_conversations
    WHERE family_id = p_family_id AND child_id = p_child_id AND task_id = p_task_id
    ORDER BY created_at DESC LIMIT 1;
    IF v_conversation_id IS NULL THEN
        INSERT INTO public.task_conversations (family_id, child_id, task_id)
        VALUES (p_family_id, p_child_id, p_task_id) RETURNING id INTO v_conversation_id;
    END IF;
    INSERT INTO public.task_messages (family_id, child_id, conversation_id, role, content)
    VALUES (p_family_id, p_child_id, v_conversation_id, p_role, p_content) RETURNING id INTO v_id;
    RETURN jsonb_build_object('messageId', v_id, 'conversationId', v_conversation_id);
END;
$function$;

-- 作业消息列表：返回最近 N 条，越权返回空数组。
CREATE OR REPLACE FUNCTION public.cb_task_messages(
    p_family_id bigint, p_child_id bigint, p_task_id bigint, p_limit int
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_items jsonb;
BEGIN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', m.id, 'role', m.role, 'content', m.content, 'createdAt', m.created_at
    ) ORDER BY m.created_at ASC), '[]'::jsonb)
    INTO v_items
    FROM (
        SELECT msg.* FROM public.task_messages msg
        JOIN public.task_conversations c ON c.id = msg.conversation_id
        WHERE c.family_id = p_family_id AND c.child_id = p_child_id AND c.task_id = p_task_id
        ORDER BY msg.created_at DESC LIMIT p_limit
    ) m;
    RETURN jsonb_build_object('items', v_items);
END;
$function$;

-- 统一授权：仅 service_role。
DO $auth$
DECLARE fn record;
BEGIN
    FOR fn IN SELECT proname, oidvectortypes(proargtypes) AS args FROM pg_proc
              WHERE pronamespace = 'public'::regnamespace
                AND proname IN (
                    'cb_task_create', 'cb_task_list', 'cb_task_get', 'cb_task_submit',
                    'cb_task_set_grade', 'cb_task_message_add', 'cb_task_messages'
                )
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION public.%I(%s) FROM PUBLIC, anon, authenticated', fn.proname, fn.args);
        EXECUTE format('GRANT EXECUTE ON FUNCTION public.%I(%s) TO service_role', fn.proname, fn.args);
    END LOOP;
END;
$auth$;
