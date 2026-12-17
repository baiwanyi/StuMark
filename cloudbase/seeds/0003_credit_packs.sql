-- 积分包种子：S/M/L 三档补充包，credit_amount 为面额、price_fen 为售价。
-- 幂等：以 sku_code 唯一键冲突即跳过；只追加初始化数据，不覆盖运营期调整。
-- 关键约束：发放时生成 24 个月有效期的 credit_batches 批次，剩余额按 FIFO 扣减。

INSERT INTO public.credit_packs (sku_code, title, credit_amount, price_fen, status)
VALUES ('pack_s', '积分包 S', 500, 4900, 'active'),
       ('pack_m', '积分包 M', 1200, 9900, 'active'),
       ('pack_l', '积分包 L', 3000, 19900, 'active')
ON CONFLICT (sku_code) DO NOTHING;
