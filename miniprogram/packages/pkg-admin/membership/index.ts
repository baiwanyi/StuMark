/**
 * 家长中心-套餐与点数：展示当前订阅、生效套餐与积分包；Android 展示价格，iOS 隐藏价格与购买入口。
 * 复用约定：套餐积分包与订阅经 services/billing 查询；余额经 services/points 查询。
 * 关键约束：本轮不含下单与支付（能力未开放），不展示购买按钮与外部支付引导；
 * iOS 端按平台判断隐藏价格，服务端后续仍需按平台拦截下单。
 */
import { waitForBootstrapped } from '../../../app'
import { getSubscription, listPacks, listPlans, type CreditPack, type Plan, type Subscription } from '../../../services/billing'
import { getCreditBalance } from '../../../services/points'

/** 平台：iOS 隐藏价格 */
function isIos(): boolean {
    try {
        return wx.getSystemInfoSync().platform === 'ios'
    } catch {
        return false
    }
}

/** 分转元展示 */
function toYuan(fen: number): string {
    return (fen / 100).toFixed(2)
}

Page({
    data: {
        title: '套餐与点数',
        isIos: false,
        balance: 0,
        subscription: null as Subscription | null,
        plans: [] as (Plan & { readonly priceText: string })[],
        packs: [] as (CreditPack & { readonly priceText: string })[],
        errorMessage: '',
    },
    async onLoad(): Promise<void> {
        await waitForBootstrapped()
        this.setData({ isIos: isIos() })
        await this.loadAll()
    },
    async loadAll(): Promise<void> {
        this.setData({ errorMessage: '' })
        try {
            const [balance, subscription, plans, packs] = await Promise.all([
                getCreditBalance(), getSubscription(), listPlans(), listPacks(),
            ])
            this.setData({
                balance: balance.balance,
                subscription: subscription.found ? subscription : null,
                plans: plans.items.map((item) => ({ ...item, priceText: toYuan(item.priceFen) })),
                packs: packs.items.map((item) => ({ ...item, priceText: toYuan(item.priceFen) })),
            })
        } catch (error) {
            this.setData({ errorMessage: error instanceof Error ? error.message : '套餐信息加载失败' })
        }
    },
    onRetry(): void {
        void this.loadAll()
    },
})
