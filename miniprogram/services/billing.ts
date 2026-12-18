/**
 * 商业化服务：封装 billing 域的套餐/积分包/订单/订阅查询与道具模式下单。
 * 复用约定：统一经 services/api 的 callApi，DTO 与后端 billing 服务白名单字段对齐；下单所需 loginCode 由 wx.login 获取。
 * 关键约束：页面不直接拼 API 路径；订单列表按家庭由服务端过滤；下单仅家长可用，支付结果以后端回调为准。
 */
import { callApi } from './api'

/** 套餐 DTO */
export interface Plan {
    readonly planCode: string
    readonly title: string
    readonly priceFen: number
    readonly creditPerPeriod: number
    readonly periodMonths: number
}

/** 积分包 DTO */
export interface CreditPack {
    readonly skuCode: string
    readonly title: string
    readonly creditAmount: number
    readonly priceFen: number
}

/** 订单 DTO */
export interface Order {
    readonly id: number
    readonly orderNo: string
    readonly orderType: string
    readonly skuCode: string
    readonly amountFen: number
    readonly creditAmount: number
    readonly status: string
    readonly platform: string
    readonly createdAt: unknown
}

/** 当前订阅 DTO */
export interface Subscription {
    readonly found: boolean
    readonly planCode: string
    readonly status: string
    readonly periodStart: unknown
    readonly periodEnd: unknown
    readonly creditPerPeriod: number
    readonly autoRenew: boolean
    readonly platform: string
}

/** 生效套餐 */
export function listPlans(): Promise<{ readonly items: readonly Plan[] }> {
    return callApi('billing', 'plans', {})
}

/** 生效积分包 */
export function listPacks(): Promise<{ readonly items: readonly CreditPack[] }> {
    return callApi('billing', 'packs', {})
}

/** 订单列表 */
export function listOrders(status = '', limit = 20, offset = 0): Promise<{
    readonly total: number
    readonly items: readonly Order[]
}> {
    return callApi('billing', 'orders', { status, limit, offset })
}

/** 当前订阅 */
export function getSubscription(): Promise<Subscription> {
    return callApi('billing', 'subscription', {})
}

/** 虚拟支付下单参数：透传给 wx.requestVirtualPayment */
export interface VirtualPayData {
    readonly signData: {
        readonly offerId: string
        readonly buyQuantity: number
        readonly env: number
        readonly currencyType: 'CNY'
        readonly productId: string
        readonly goodsPrice: number
        readonly outTradeNo: string
        readonly attach: string
    }
    readonly mode: 'short_series_goods'
    readonly paySig: string
    readonly signature: string
}

/** 道具模式下单：内部 wx.login 获取 code，返回虚拟支付参数 */
export async function createOrder(
    orderType: 'subscription' | 'topup',
    skuCode: string,
): Promise<{ readonly orderNo: string; readonly payData: VirtualPayData }> {
    const loginResult = await wx.login()
    if (!loginResult.code) throw new Error('微信登录失败，请重试')
    return callApi('billing', 'order-create', { orderType, skuCode, loginCode: loginResult.code })
}

/** 订单状态查询：供前端轮询支付结果 */
export function getOrder(orderNo: string): Promise<{ readonly found: boolean; readonly status: string; readonly creditAmount: number }> {
    return callApi('billing', 'order-get', { orderNo })
}
