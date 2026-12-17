-- P1 业务 RPC：周报、学习中心（课程/预习/心得/测验）与题库浏览的参数化数据访问。
-- 所有函数以 family_id + child_id 强制过滤租户；只返回白名单字段；只授 service_role。
-- 幂等写以唯一键约束；写操作由服务层先做令牌版本校验与点数预扣。

-- ===== 周报 =====

-- 周报 upsert：按 (child, year, week) 唯一，重复提交更新内容与年份周次不变的记录。
CREATE OR REPLACE FUNCTION public.cb_weekly_upsert(
    p_family_id bigint, p_child_id bigint, p_year integer, p_week smallint, p_content jsonb
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_id bigint;
BEGIN
    INSERT INTO public.weekly_reports (family_id, child_id, year, week_number, content)
    VALUES (p_family_id, p_child_id, p_year, p_week, p_content)
    ON CONFLICT (child_id, year, week_number) DO UPDATE SET content = EXCLUDED.content
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('reportId', v_id);
END;
$function$;

-- 周报分析写入：只写 AI 分析 JSONB。
CREATE OR REPLACE FUNCTION public.cb_weekly_set_analysis(
    p_family_id bigint, p_report_id bigint, p_analysis jsonb
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
BEGIN
    UPDATE public.weekly_reports SET analysis = p_analysis
    WHERE id = p_report_id AND family_id = p_family_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
    RETURN jsonb_build_object('ok', true);
END;
$function$;

-- 周报列表：按家庭+孩子，可选年份过滤。
CREATE OR REPLACE FUNCTION public.cb_weekly_list(
    p_family_id bigint, p_child_id bigint, p_year integer, p_limit integer, p_offset integer
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_items jsonb; v_total bigint;
BEGIN
    SELECT count(*) INTO v_total FROM public.weekly_reports
    WHERE family_id = p_family_id AND child_id = p_child_id AND (p_year = 0 OR year = p_year);
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', id, 'year', year, 'weekNumber', week_number,
        'hasAnalysis', analysis IS NOT NULL, 'createdAt', created_at
    ) ORDER BY year DESC, week_number DESC), '[]'::jsonb) INTO v_items
    FROM (
        SELECT * FROM public.weekly_reports
        WHERE family_id = p_family_id AND child_id = p_child_id AND (p_year = 0 OR year = p_year)
        ORDER BY year DESC, week_number DESC LIMIT p_limit OFFSET p_offset
    ) page;
    RETURN jsonb_build_object('total', v_total, 'items', v_items);
END;
$function$;

-- 周报详情：按家庭+ID 返回白名单字段。
CREATE OR REPLACE FUNCTION public.cb_weekly_get(p_family_id bigint, p_report_id bigint)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_row public.weekly_reports%ROWTYPE;
BEGIN
    SELECT * INTO v_row FROM public.weekly_reports WHERE id = p_report_id AND family_id = p_family_id;
    IF NOT FOUND THEN RETURN jsonb_build_object('found', false); END IF;
    RETURN jsonb_build_object('found', true, 'id', v_row.id, 'childId', v_row.child_id,
        'year', v_row.year, 'weekNumber', v_row.week_number,
        'content', v_row.content, 'analysis', v_row.analysis);
END;
$function$;

-- 周报对话：读取消息列表。
CREATE OR REPLACE FUNCTION public.cb_weekly_messages(p_family_id bigint, p_report_id bigint)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_items jsonb;
BEGIN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', m.id, 'role', m.role, 'content', m.content, 'createdAt', m.created_at
    ) ORDER BY m.id), '[]'::jsonb) INTO v_items
    FROM public.weekly_messages m
    WHERE m.family_id = p_family_id AND m.conversation_id IN (
        SELECT id FROM public.weekly_conversations WHERE family_id = p_family_id AND weekly_report_id = p_report_id
    );
    RETURN jsonb_build_object('items', v_items);
END;
$function$;

-- 周报对话追加：确保会话存在后写一条消息。
CREATE OR REPLACE FUNCTION public.cb_weekly_message_add(
    p_family_id bigint, p_child_id bigint, p_report_id bigint, p_role text, p_content text
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_conv_id bigint; v_msg_id bigint;
BEGIN
    SELECT id INTO v_conv_id FROM public.weekly_conversations
    WHERE family_id = p_family_id AND weekly_report_id = p_report_id;
    IF NOT FOUND THEN
        INSERT INTO public.weekly_conversations (family_id, child_id, weekly_report_id)
        VALUES (p_family_id, p_child_id, p_report_id) RETURNING id INTO v_conv_id;
    END IF;
    INSERT INTO public.weekly_messages (family_id, child_id, conversation_id, role, content)
    VALUES (p_family_id, p_child_id, v_conv_id, p_role, p_content) RETURNING id INTO v_msg_id;
    RETURN jsonb_build_object('messageId', v_msg_id);
END;
$function$;

-- ===== 学习中心 =====

-- 课程 upsert：按 (child, subject, topic) 唯一。
CREATE OR REPLACE FUNCTION public.cb_lesson_upsert(
    p_family_id bigint, p_child_id bigint, p_member_id bigint, p_subject text, p_topic text
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_id bigint;
BEGIN
    INSERT INTO public.stumark_lessons (family_id, child_id, subject, topic, created_by)
    VALUES (p_family_id, p_child_id, p_subject, p_topic, p_member_id)
    ON CONFLICT (child_id, subject, topic) DO UPDATE SET topic = EXCLUDED.topic
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('lessonId', v_id);
END;
$function$;

-- 课程列表：带预习/心得/测验分数。
CREATE OR REPLACE FUNCTION public.cb_lesson_list(
    p_family_id bigint, p_child_id bigint, p_limit integer, p_offset integer
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_items jsonb; v_total bigint;
BEGIN
    SELECT count(*) INTO v_total FROM public.stumark_lessons WHERE family_id = p_family_id AND child_id = p_child_id;
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', l.id, 'subject', l.subject, 'topic', l.topic, 'createdAt', l.created_at,
        'previewScore', (SELECT completeness FROM public.stumark_previews pv WHERE pv.lesson_id = l.id),
        'noteScore', (SELECT completeness FROM public.stumark_notes n WHERE n.lesson_id = l.id ORDER BY n.id DESC LIMIT 1),
        'quizScore', (SELECT score FROM public.stumark_quiz q WHERE q.lesson_id = l.id AND q.score IS NOT NULL ORDER BY q.id DESC LIMIT 1)
    ) ORDER BY l.id DESC), '[]'::jsonb) INTO v_items
    FROM (
        SELECT * FROM public.stumark_lessons WHERE family_id = p_family_id AND child_id = p_child_id
        ORDER BY id DESC LIMIT p_limit OFFSET p_offset
    ) l;
    RETURN jsonb_build_object('total', v_total, 'items', v_items);
END;
$function$;

-- 预习 upsert：按课程唯一，写导学与 AI 分析。
CREATE OR REPLACE FUNCTION public.cb_preview_upsert(
    p_family_id bigint, p_child_id bigint, p_lesson_id bigint, p_content jsonb, p_analysis jsonb, p_completeness integer
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_id bigint;
BEGIN
    INSERT INTO public.stumark_previews (family_id, child_id, lesson_id, content, analysis, completeness)
    VALUES (p_family_id, p_child_id, p_lesson_id, p_content, p_analysis, p_completeness)
    ON CONFLICT (lesson_id) DO UPDATE SET content = EXCLUDED.content, analysis = EXCLUDED.analysis,
        completeness = EXCLUDED.completeness
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('previewId', v_id);
END;
$function$;

-- 预习详情。
CREATE OR REPLACE FUNCTION public.cb_preview_get(p_family_id bigint, p_lesson_id bigint)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_row public.stumark_previews%ROWTYPE;
BEGIN
    SELECT * INTO v_row FROM public.stumark_previews WHERE lesson_id = p_lesson_id AND family_id = p_family_id;
    IF NOT FOUND THEN RETURN jsonb_build_object('found', false); END IF;
    RETURN jsonb_build_object('found', true, 'id', v_row.id, 'content', v_row.content,
        'analysis', v_row.analysis, 'completeness', v_row.completeness);
END;
$function$;

-- 心得写入：费曼四问 + AI 评估。
CREATE OR REPLACE FUNCTION public.cb_note_upsert(
    p_family_id bigint, p_child_id bigint, p_lesson_id bigint, p_subject text, p_topic text,
    p_content jsonb, p_evaluation jsonb, p_completeness integer
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_id bigint;
BEGIN
    INSERT INTO public.stumark_notes (family_id, child_id, lesson_id, subject, topic, content, evaluation, completeness)
    VALUES (p_family_id, p_child_id, p_lesson_id, p_subject, p_topic, p_content, p_evaluation, p_completeness)
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('noteId', v_id);
END;
$function$;

-- 心得详情。
CREATE OR REPLACE FUNCTION public.cb_note_get(p_family_id bigint, p_note_id bigint)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_row public.stumark_notes%ROWTYPE;
BEGIN
    SELECT * INTO v_row FROM public.stumark_notes WHERE id = p_note_id AND family_id = p_family_id;
    IF NOT FOUND THEN RETURN jsonb_build_object('found', false); END IF;
    RETURN jsonb_build_object('found', true, 'id', v_row.id, 'lessonId', v_row.lesson_id,
        'content', v_row.content, 'evaluation', v_row.evaluation, 'completeness', v_row.completeness);
END;
$function$;

-- 心得评估回写：worker 产出评估结果后更新，不改四问内容。
CREATE OR REPLACE FUNCTION public.cb_note_set_evaluation(
    p_family_id bigint, p_note_id bigint, p_evaluation jsonb, p_completeness integer
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
BEGIN
    UPDATE public.stumark_notes SET evaluation = p_evaluation, completeness = p_completeness
    WHERE id = p_note_id AND family_id = p_family_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
    RETURN jsonb_build_object('ok', true);
END;
$function$;

-- 测验创建：由 worker 产出题目后落库，deadline_at 由服务端计算传入。
CREATE OR REPLACE FUNCTION public.cb_quiz_create(
    p_family_id bigint, p_child_id bigint, p_lesson_id bigint, p_note_id bigint,
    p_questions jsonb, p_deadline_at bigint
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_id bigint;
BEGIN
    IF EXISTS (SELECT 1 FROM public.stumark_quiz WHERE note_id = p_note_id AND submitted_at IS NULL) THEN
        RETURN jsonb_build_object('replayed', true);
    END IF;
    INSERT INTO public.stumark_quiz (family_id, child_id, lesson_id, note_id, questions, deadline_at)
    VALUES (p_family_id, p_child_id, p_lesson_id, p_note_id, p_questions, p_deadline_at)
    RETURNING id INTO v_id;
    RETURN jsonb_build_object('quizId', v_id, 'replayed', false);
END;
$function$;

-- 测验提交：限时以服务端 now 判定（超时按自动提交），写答案与状态。
CREATE OR REPLACE FUNCTION public.cb_quiz_submit(
    p_family_id bigint, p_quiz_id bigint, p_answers jsonb, p_now bigint
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_deadline bigint; v_status text;
BEGIN
    SELECT deadline_at, status INTO v_deadline, v_status FROM public.stumark_quiz
    WHERE id = p_quiz_id AND family_id = p_family_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
    IF v_status <> 'pending' THEN RETURN jsonb_build_object('accepted', false, 'reason', 'already_submitted'); END IF;
    UPDATE public.stumark_quiz SET answers = p_answers, status = 'submitted', submitted_at = LEAST(p_now, v_deadline)
    WHERE id = p_quiz_id AND family_id = p_family_id;
    RETURN jsonb_build_object('accepted', true, 'timedOut', p_now > v_deadline);
END;
$function$;

-- 测验批改写入：由 worker 产出结果后落库。
CREATE OR REPLACE FUNCTION public.cb_quiz_set_result(
    p_family_id bigint, p_quiz_id bigint, p_results jsonb, p_score integer
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
BEGIN
    UPDATE public.stumark_quiz SET results = p_results, score = p_score, status = 'graded'
    WHERE id = p_quiz_id AND family_id = p_family_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
    RETURN jsonb_build_object('ok', true);
END;
$function$;

-- 测验详情：按家庭+ID 返回白名单字段。
CREATE OR REPLACE FUNCTION public.cb_quiz_get(p_family_id bigint, p_quiz_id bigint)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_row public.stumark_quiz%ROWTYPE;
BEGIN
    SELECT * INTO v_row FROM public.stumark_quiz WHERE id = p_quiz_id AND family_id = p_family_id;
    IF NOT FOUND THEN RETURN jsonb_build_object('found', false); END IF;
    RETURN jsonb_build_object('found', true, 'id', v_row.id, 'childId', v_row.child_id,
        'lessonId', v_row.lesson_id, 'noteId', v_row.note_id, 'status', v_row.status,
        'questions', v_row.questions, 'answers', v_row.answers, 'results', v_row.results,
        'score', v_row.score, 'deadlineAt', v_row.deadline_at, 'submittedAt', v_row.submitted_at);
END;
$function$;

-- ===== 题库 =====

-- 题库文档列表。
CREATE OR REPLACE FUNCTION public.cb_library_docs(p_family_id bigint)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_items jsonb;
BEGIN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', id, 'title', title, 'subject', subject, 'version', version
    ) ORDER BY id), '[]'::jsonb) INTO v_items
    FROM public.library_docs WHERE family_id = p_family_id AND status = 'active';
    RETURN jsonb_build_object('items', v_items);
END;
$function$;

-- 题库题目列表：按文档+科目过滤，非专业版试看由服务层限制条数。
CREATE OR REPLACE FUNCTION public.cb_library_items(
    p_family_id bigint, p_doc_id bigint, p_subject text, p_limit integer, p_offset integer
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_items jsonb; v_total bigint;
BEGIN
    SELECT count(*) INTO v_total FROM public.library_items
    WHERE family_id = p_family_id AND status = 'active'
      AND (p_doc_id = 0 OR doc_id = p_doc_id) AND (p_subject = '' OR subject = p_subject);
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', id, 'docId', doc_id, 'title', title, 'subject', subject,
        'difficulty', difficulty, 'tags', tags, 'hasImages', jsonb_array_length(image_keys) > 0
    ) ORDER BY id), '[]'::jsonb) INTO v_items
    FROM (
        SELECT * FROM public.library_items
        WHERE family_id = p_family_id AND status = 'active'
          AND (p_doc_id = 0 OR doc_id = p_doc_id) AND (p_subject = '' OR subject = p_subject)
        ORDER BY id LIMIT p_limit OFFSET p_offset
    ) page;
    RETURN jsonb_build_object('total', v_total, 'items', v_items);
END;
$function$;

-- 题库题目详情（含答案提示，供 AI 思路服务读取）。
CREATE OR REPLACE FUNCTION public.cb_library_item_get(p_family_id bigint, p_item_id bigint)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_row public.library_items%ROWTYPE;
BEGIN
    SELECT * INTO v_row FROM public.library_items WHERE id = p_item_id AND family_id = p_family_id;
    IF NOT FOUND THEN RETURN jsonb_build_object('found', false); END IF;
    RETURN jsonb_build_object('found', true, 'id', v_row.id, 'title', v_row.title,
        'subject', v_row.subject, 'difficulty', v_row.difficulty, 'answerHint', v_row.answer_hint);
END;
$function$;

-- ===== AI 任务（P1 worker 用） =====

-- 任务入队：由 api 服务层预扣点数后调用，唯一幂等键防重复。
CREATE OR REPLACE FUNCTION public.cb_ai_task_enqueue(
    p_family_id bigint, p_child_id bigint, p_task_type text, p_payload jsonb, p_idempotency_key text
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_id bigint;
BEGIN
    INSERT INTO public.ai_tasks (family_id, child_id, task_type, idempotency_key, payload)
    VALUES (p_family_id, p_child_id, p_task_type, p_idempotency_key, p_payload)
    ON CONFLICT (idempotency_key) DO NOTHING RETURNING id INTO v_id;
    IF v_id IS NULL THEN
        SELECT id INTO v_id FROM public.ai_tasks WHERE idempotency_key = p_idempotency_key;
        RETURN jsonb_build_object('taskId', v_id, 'replayed', true);
    END IF;
    RETURN jsonb_build_object('taskId', v_id, 'replayed', false);
END;
$function$;

-- 任务领取：FOR UPDATE SKIP LOCKED 并发安全，租约由 worker 时长传入。
CREATE OR REPLACE FUNCTION public.cb_ai_task_claim(p_lease_until timestamptz)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_task public.ai_tasks%ROWTYPE;
BEGIN
    SELECT * INTO v_task FROM public.ai_tasks
    WHERE status = 'pending' AND (lease_until IS NULL OR lease_until <= CURRENT_TIMESTAMP)
      AND attempts < max_attempts
    ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1;
    IF NOT FOUND THEN RETURN jsonb_build_object('claimed', false); END IF;
    UPDATE public.ai_tasks SET status = 'running', attempts = attempts + 1, lease_until = p_lease_until
    WHERE id = v_task.id;
    RETURN jsonb_build_object('claimed', true, 'id', v_task.id, 'familyId', v_task.family_id,
        'childId', v_task.child_id, 'taskType', v_task.task_type, 'payload', v_task.payload,
        'attempts', v_task.attempts + 1, 'maxAttempts', v_task.max_attempts);
END;
$function$;

-- 任务成功：写结果并置 succeeded。
CREATE OR REPLACE FUNCTION public.cb_ai_task_succeed(p_task_id bigint, p_result jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
BEGIN
    UPDATE public.ai_tasks SET status = 'succeeded', result = p_result, lease_until = NULL
    WHERE id = p_task_id AND status = 'running';
    RETURN jsonb_build_object('ok', FOUND);
END;
$function$;

-- 任务失败：写错误；未达上限回 pending 供重试，达上限置 failed。
CREATE OR REPLACE FUNCTION public.cb_ai_task_fail(p_task_id bigint, p_error text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_attempts int; v_max int; v_status text;
BEGIN
    SELECT attempts, max_attempts INTO v_attempts, v_max FROM public.ai_tasks WHERE id = p_task_id;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false); END IF;
    IF v_attempts < v_max THEN
        UPDATE public.ai_tasks SET status = 'pending', last_error = p_error, lease_until = NULL
        WHERE id = p_task_id;
        v_status := 'retry';
    ELSE
        UPDATE public.ai_tasks SET status = 'failed', last_error = p_error, lease_until = NULL
        WHERE id = p_task_id;
        v_status := 'failed';
    END IF;
    RETURN jsonb_build_object('ok', true, 'status', v_status);
END;
$function$;

-- 任务状态查询：供前端轮询。
CREATE OR REPLACE FUNCTION public.cb_ai_task_get(p_family_id bigint, p_task_id bigint)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_row public.ai_tasks%ROWTYPE;
BEGIN
    SELECT * INTO v_row FROM public.ai_tasks WHERE id = p_task_id AND family_id = p_family_id;
    IF NOT FOUND THEN RETURN jsonb_build_object('found', false); END IF;
    RETURN jsonb_build_object('found', true, 'id', v_row.id, 'taskType', v_row.task_type,
        'status', v_row.status, 'result', v_row.result, 'error', v_row.last_error);
END;
$function$;

-- 统一授权：仅 service_role。
DO $auth$
DECLARE fn record;
BEGIN
    FOR fn IN SELECT proname, oidvectortypes(proargtypes) AS args FROM pg_proc
              WHERE pronamespace = 'public'::regnamespace
                AND proname IN (
                    'cb_weekly_upsert','cb_weekly_set_analysis','cb_weekly_list','cb_weekly_get',
                    'cb_weekly_messages','cb_weekly_message_add','cb_lesson_upsert','cb_lesson_list',
                    'cb_preview_upsert','cb_preview_get','cb_note_upsert','cb_note_get','cb_note_set_evaluation',
                    'cb_quiz_create','cb_quiz_submit','cb_quiz_set_result','cb_quiz_get',
                    'cb_library_docs','cb_library_items','cb_library_item_get',
                    'cb_ai_task_enqueue','cb_ai_task_claim','cb_ai_task_succeed','cb_ai_task_fail','cb_ai_task_get'
                )
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION public.%I(%s) FROM PUBLIC, anon, authenticated', fn.proname, fn.args);
        EXECUTE format('GRANT EXECUTE ON FUNCTION public.%I(%s) TO service_role', fn.proname, fn.args);
    END LOOP;
END;
$auth$;
