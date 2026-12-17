-- S3 作业 AI 起名与对话回写：为 worker 提供参数化、幂等的业务回写入口。
-- 依据 docs/小程序开发方案.md 的 S3 作业 AI 能力，出题结果存 ai_tasks.result 不落业务表，
-- 起名回写 tasks.title（同值重复更新幂等），对话回写 assistant 消息（按 source_ai_task_id 幂等）。
-- 关键不变量：全部强制 family_id + child_id + task_id 三重隔离；只授 service_role。

-- 对话消息来源 AI 任务列与部分唯一索引：同一次 AI 任务只回写一条 assistant 消息。
ALTER TABLE public.task_messages ADD COLUMN IF NOT EXISTS source_ai_task_id BIGINT;
CREATE UNIQUE INDEX IF NOT EXISTS uq_task_msg_source_ai
    ON public.task_messages (source_ai_task_id) WHERE source_ai_task_id IS NOT NULL;

-- AI 起名回写：仅更新本家庭本孩子的作业标题，重复执行为同值更新。
CREATE OR REPLACE FUNCTION public.cb_task_set_title(
    p_family_id bigint, p_child_id bigint, p_task_id bigint, p_title varchar
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
BEGIN
    UPDATE public.tasks SET title = p_title
    WHERE id = p_task_id AND family_id = p_family_id AND child_id = p_child_id;
    IF NOT FOUND THEN RETURN jsonb_build_object('ok', false); END IF;
    RETURN jsonb_build_object('ok', true);
END;
$function$;

-- AI 对话回复回写：按 source_ai_task_id 幂等，重复调用返回既有消息不重复插入；越权返回 messageId=null。
CREATE OR REPLACE FUNCTION public.cb_task_chat_reply(
    p_family_id bigint, p_child_id bigint, p_task_id bigint,
    p_source_ai_task_id bigint, p_content text
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE v_conversation_id bigint; v_id bigint;
BEGIN
    SELECT id INTO v_conversation_id FROM public.task_conversations
    WHERE family_id = p_family_id AND child_id = p_child_id AND task_id = p_task_id
    ORDER BY created_at DESC LIMIT 1;
    IF v_conversation_id IS NULL THEN RETURN jsonb_build_object('messageId', null, 'replayed', false); END IF;
    INSERT INTO public.task_messages (family_id, child_id, conversation_id, role, content, source_ai_task_id)
    VALUES (p_family_id, p_child_id, v_conversation_id, 'assistant', p_content, p_source_ai_task_id)
    ON CONFLICT (source_ai_task_id) WHERE source_ai_task_id IS NOT NULL DO NOTHING
    RETURNING id INTO v_id;
    IF v_id IS NOT NULL THEN RETURN jsonb_build_object('messageId', v_id, 'replayed', false); END IF;
    SELECT id INTO v_id FROM public.task_messages WHERE source_ai_task_id = p_source_ai_task_id;
    RETURN jsonb_build_object('messageId', v_id, 'replayed', true);
END;
$function$;

-- 统一授权：仅 service_role。
DO $auth$
DECLARE fn record;
BEGIN
    FOR fn IN SELECT proname, oidvectortypes(proargtypes) AS args FROM pg_proc
              WHERE pronamespace = 'public'::regnamespace
                AND proname IN ('cb_task_set_title', 'cb_task_chat_reply')
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION public.%I(%s) FROM PUBLIC, anon, authenticated', fn.proname, fn.args);
        EXECUTE format('GRANT EXECUTE ON FUNCTION public.%I(%s) TO service_role', fn.proname, fn.args);
    END LOOP;
END;
$auth$;
