-- 系统开关种子：AI/支付/降级开关与每日成本预算默认值。
-- 幂等：以 key 唯一键冲突即跳过，不覆盖运营期调整值。
-- 关键约束：value 为 JSONB，布尔开关用 enabled 字段、预算用 amount 字段；脚本读取时按 key 精确取值。

INSERT INTO public.system_flags (key, value, remark)
VALUES ('ai_enabled', '{"enabled": true}'::jsonb, 'AI 能力总开关'),
       ('payment_enabled', '{"enabled": false}'::jsonb, '虚拟支付总开关'),
       ('degrade_mode', '{"enabled": false}'::jsonb, '降级模式：关闭高成本调用'),
       ('daily_cost_budget', '{"amount": 50000}'::jsonb, '每日 AI 成本预算（分）')
ON CONFLICT (key) DO NOTHING;
