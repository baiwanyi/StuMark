-- 套餐种子：免费/标准/专业三档，price_fen 与 credit_per_period 为初始价目快照。
-- 幂等：以 plan_code 唯一键冲突即跳过；只追加初始化数据，不覆盖运营期调整。
-- 关键约束：下单时把 credit_per_period 快照进 subscriptions，后续调价不影响已签约订单。

INSERT INTO public.plans (plan_code, title, price_fen, credit_per_period, period_months, status)
VALUES ('free', '免费版', 0, 200, 1, 'active'),
       ('standard', '标准版', 9900, 1000, 1, 'active'),
       ('pro', '专业版', 29900, 3500, 1, 'active')
ON CONFLICT (plan_code) DO NOTHING;
