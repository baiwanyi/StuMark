-- 功能点数价目 v2：在 v1 基础上补齐 weekly_chat（周报对话每轮 5 点）。
-- 幂等：以 (version, action_code) 唯一键冲突即跳过；v2 为完整版本，包含全部动作，
-- 因 cb_credit_price_list 只取 max(version)，缺项会导致对应动作走兜底价。
-- 只追加新版本，不修改 v1；公告早于生效，保证变更提前公示。

INSERT INTO public.credit_price_list (version, action_code, credit_cost, effective_from, announced_at)
VALUES ('v2', 'ai_score', 5, '2026-12-17T00:00:00Z', '2026-12-11T00:00:00Z'),
       ('v2', 'ai_name', 2, '2026-12-17T00:00:00Z', '2026-12-11T00:00:00Z'),
       ('v2', 'ai_question', 3, '2026-12-17T00:00:00Z', '2026-12-11T00:00:00Z'),
       ('v2', 'ai_chat', 3, '2026-12-17T00:00:00Z', '2026-12-11T00:00:00Z'),
       ('v2', 'weekly_analyze', 8, '2026-12-17T00:00:00Z', '2026-12-11T00:00:00Z'),
       ('v2', 'weekly_chat', 5, '2026-12-17T00:00:00Z', '2026-12-11T00:00:00Z'),
       ('v2', 'note_evaluate', 6, '2026-12-17T00:00:00Z', '2026-12-11T00:00:00Z'),
       ('v2', 'note_quiz', 10, '2026-12-17T00:00:00Z', '2026-12-11T00:00:00Z')
ON CONFLICT (version, action_code) DO NOTHING;
