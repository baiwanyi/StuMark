-- 功能点数价目 v3：补齐学习中心预习分析、测验批改与题库 AI 动作。
-- 幂等：以 (version, action_code) 唯一键冲突即跳过；v3 为完整版本（含全部动作），
-- 因 cb_credit_price_list 只取 max(version) 的生效行，缺项会导致对应动作走兜底价。
-- 沿用已生效动作的实际价格（不追溯调价），仅新增缺失动作；公告早于生效。
-- action_code 沿用现有下划线命名：quiz_generate 出题复用 note_quiz，note_evaluate 评估沿用原价。

INSERT INTO public.credit_price_list (version, action_code, credit_cost, effective_from, announced_at)
VALUES ('v3', 'ai_score', 5, '2026-12-17T00:00:00Z', '2026-12-10T00:00:00Z'),
       ('v3', 'ai_name', 2, '2026-12-17T00:00:00Z', '2026-12-10T00:00:00Z'),
       ('v3', 'ai_question', 3, '2026-12-17T00:00:00Z', '2026-12-10T00:00:00Z'),
       ('v3', 'ai_chat', 3, '2026-12-17T00:00:00Z', '2026-12-10T00:00:00Z'),
       ('v3', 'weekly_analyze', 8, '2026-12-17T00:00:00Z', '2026-12-10T00:00:00Z'),
       ('v3', 'weekly_chat', 5, '2026-12-17T00:00:00Z', '2026-12-10T00:00:00Z'),
       ('v3', 'note_evaluate', 6, '2026-12-17T00:00:00Z', '2026-12-10T00:00:00Z'),
       ('v3', 'note_quiz', 10, '2026-12-17T00:00:00Z', '2026-12-10T00:00:00Z'),
       ('v3', 'preview_analyze', 10, '2026-12-17T00:00:00Z', '2026-12-10T00:00:00Z'),
       ('v3', 'quiz_grade', 50, '2026-12-17T00:00:00Z', '2026-12-10T00:00:00Z'),
       ('v3', 'library_hint', 10, '2026-12-17T00:00:00Z', '2026-12-10T00:00:00Z'),
       ('v3', 'library_paper', 60, '2026-12-17T00:00:00Z', '2026-12-10T00:00:00Z')
ON CONFLICT (version, action_code) DO NOTHING;
