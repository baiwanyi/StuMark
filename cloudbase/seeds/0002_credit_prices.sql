-- 功能点数价目种子 v1：按 action_code 定义每次 AI 调用的扣点数。
-- 幂等：以 (version, action_code) 唯一键冲突即跳过；只追加新版本，不修改旧行。
-- 关键约束：announced_at 早于 effective_from，保证变更提前公告；调用时取生效中的最新版本写流水。

INSERT INTO public.credit_price_list (version, action_code, credit_cost, effective_from, announced_at)
VALUES ('v1', 'ai_score', 5, '2026-12-01T00:00:00Z', '2026-11-24T00:00:00Z'),
       ('v1', 'ai_name', 2, '2026-12-01T00:00:00Z', '2026-11-24T00:00:00Z'),
       ('v1', 'ai_question', 3, '2026-12-01T00:00:00Z', '2026-11-24T00:00:00Z'),
       ('v1', 'ai_chat', 3, '2026-12-01T00:00:00Z', '2026-11-24T00:00:00Z'),
       ('v1', 'weekly_analyze', 8, '2026-12-01T00:00:00Z', '2026-11-24T00:00:00Z'),
       ('v1', 'note_evaluate', 6, '2026-12-01T00:00:00Z', '2026-11-24T00:00:00Z'),
       ('v1', 'note_quiz', 10, '2026-12-01T00:00:00Z', '2026-11-24T00:00:00Z')
ON CONFLICT (version, action_code) DO NOTHING;
