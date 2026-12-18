/**
 * 家长中心-套餐与点数：展示订阅、套餐、积分包并发起道具模式虚拟支付；iOS 隐藏价格与购买入口。
 * 复用约定：套餐积分包/订阅/下单经 services/billing，余额经 services/points；支付调 wx.requestVirtualPayment。
 * 关键约束：仅家长可见购买入口；前端支付成功不作为发货依据，下单后轮询订单状态；
 * iOS 按平台红线隐藏价格与购买引导，服务端仍按 owner 拦截。
 */
import { waitForBootstrapped } from '../../../app'
import {
    createOrder, getOrder, getSubscription, listPacks, listPlans,
    type CreditPack, type Plan, type Subscription, type VirtualPayData,
} from '../../../services/billing'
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
        buyingSku: '',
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
    onBuyPlan(event: { readonly currentTarget: { readonly dataset: { readonly sku?: string } } }): void {
        const sku = event.currentTarget.dataset.sku
        if (sku === undefined || sku.length === 0) return
        void this.pay('subscription', sku)
    },
    onBuyPack(event: { readonly currentTarget: { readonly dataset: { readonly sku?: string } } }): void {
        const sku = event.currentTarget.dataset.sku
        if (sku === undefined || sku.length === 0) return
        void this.pay('topup', sku)
    },
    async pay(orderType: 'subscription' | 'topup', sku: string): Promise<void> {
        if (this.data.isIos || this.data.buyingSku.length > 0) return
        this.setData({ buyingSku: sku })
        try {
            const order = await createOrder(orderType, sku)
            await this.requestVirtualPayment(order.payData)
            await this.pollOrder(order.orderNo)
        } catch (error) {
            wx.showToast({ title: error instanceof Error ? error.message : '购买失败', icon: 'none' })
        } finally {
            this.setData({ buyingSku: '' })
        }
    },
    /** 调起虚拟支付：前端成功回调不作为发货依据 */
    requestVirtualPayment(payData: VirtualPayData): Promise<void> {
        return new Promise((resolve, reject): void => {
            wx.requestVirtualPayment({
                signData: payData.signData,
                paySig: payData.paySig,
                signature: payData.signature,
                mode: payData.mode as 'short_series_goods',
                success: (): void => { resolve() },
                fail: (): void => { reject(new Error('支付未成功')) },
            })
        })
    },
    /** 轮询订单状态：发货以平台回调为准，前端只等 delivered 后刷新 */
    pollOrder(orderNo: string): Promise<void> {
        return new Promise((resolve): void => {
            const startedAt = Date.now()
            const timer = setInterval((): void => {
                void (async (): Promise<void> => {
                    try {
                        const result = await getOrder(orderNo)
                        if (result.status === 'delivered' || result.status === 'refunded' || result.status === 'closed') {
                            clearInterval(timer)
                            wx.showToast({ title: result.status === 'delivered' ? '购买成功' : '订单未生效', icon: 'none' })
                            await this.loadAll()
                            resolve()
                            return
                        }
                    } catch {
                        // 查询失败继续轮询
                    }
                    if (Date.now() - startedAt > 120_000) {
                        clearInterval(timer)
                        wx.showToast({ title: '支付处理中，请稍后查看订单', icon: 'none' })
                        resolve()
                    }
                })()
            }, 3000)
        })
    },
})
