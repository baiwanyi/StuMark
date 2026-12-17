/**
 * 商业化查询服务：封装 billing 域的套餐、积分包、订单与订阅查询，供家长中心页面调用。
 * 复用约定：统一经 services/api 的 callApi，DTO 与后端 billing 服务白名单字段对齐。
 * 关键约束：本服务只读，不含下单/支付；页面不直接拼 API 路径；订单列表按家庭由服务端过滤。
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
