/**
 * billing 域服务：套餐、积分包、订单与当前订阅的只读查询。
 * 复用约定：数据经 cb_billing_* 参数化 RPC 获取，分页复用 lib/point 的 normalizePaging；
 * 令牌版本二次校验复用 family 服务，返回 DTO 白名单收窄。
 * 关键约束：本域不提供下单/发货/退款（依赖平台凭据与验签，属后续阶段）；订单与订阅强制按家庭过滤；
 * 价格与点数为冻结快照，只展示不在此改写；越权由 family_id 条件返回空集合。
 */
import { assertIdentityCurrent } from './family'
import { normalizePaging } from './point'
import { callRpcObject, readBool, readInt, readObjectArray } from '../lib/rpc'
import { type IdentityScope } from '../lib/scope'

/** 套餐 DTO */
export interface PlanDto {
    readonly planCode: string
    readonly title: string
    readonly priceFen: number
    readonly creditPerPeriod: number
    readonly periodMonths: number
}

/** 积分包 DTO */
export interface PackDto {
    readonly skuCode: string
    readonly title: string
    readonly creditAmount: number
    readonly priceFen: number
}

/** 订单 DTO */
export interface OrderDto {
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
export interface SubscriptionDto {
    readonly found: boolean
    readonly planCode: string
    readonly status: string
    readonly periodStart: unknown
    readonly periodEnd: unknown
    readonly creditPerPeriod: number
    readonly autoRenew: boolean
    readonly platform: string
}

/** 查询生效套餐 */
export async function listPlans(identity: IdentityScope): Promise<{ readonly items: readonly PlanDto[] }> {
    await assertIdentityCurrent(identity)
    const data = await callRpcObject('cb_billing_plans', {})
    const items = readObjectArray(data['items']).map((item): PlanDto => ({
        planCode: typeof item['planCode'] === 'string' ? item['planCode'] : '',
        title: typeof item['title'] === 'string' ? item['title'] : '',
        priceFen: readInt(item['priceFen']) ?? 0,
        creditPerPeriod: readInt(item['creditPerPeriod']) ?? 0,
        periodMonths: readInt(item['periodMonths']) ?? 1,
    }))
    return { items }
}

/** 查询生效积分包 */
export async function listPacks(identity: IdentityScope): Promise<{ readonly items: readonly PackDto[] }> {
    await assertIdentityCurrent(identity)
    const data = await callRpcObject('cb_billing_packs', {})
    const items = readObjectArray(data['items']).map((item): PackDto => ({
        skuCode: typeof item['skuCode'] === 'string' ? item['skuCode'] : '',
        title: typeof item['title'] === 'string' ? item['title'] : '',
        creditAmount: readInt(item['creditAmount']) ?? 0,
        priceFen: readInt(item['priceFen']) ?? 0,
    }))
    return { items }
}

/** 查询订单列表：按家庭过滤并分页，可按状态筛选 */
export async function listOrders(
    identity: IdentityScope,
    status: unknown,
    limit: unknown,
    offset: unknown,
): Promise<{ readonly total: number; readonly items: readonly OrderDto[] }> {
    await assertIdentityCurrent(identity)
    const paging = normalizePaging(limit, offset)
    const statusFilter = typeof status === 'string'
        && ['created', 'paid', 'delivered', 'failed', 'refunded', 'closed'].includes(status) ? status : ''
    const data = await callRpcObject('cb_billing_orders', {
        p_family_id: identity.familyId,
        p_status: statusFilter,
        p_limit: paging.limit,
        p_offset: paging.offset,
    })
    const items = readObjectArray(data['items']).map((item): OrderDto => ({
        id: readInt(item['id']) ?? 0,
        orderNo: typeof item['orderNo'] === 'string' ? item['orderNo'] : '',
        orderType: typeof item['orderType'] === 'string' ? item['orderType'] : '',
        skuCode: typeof item['skuCode'] === 'string' ? item['skuCode'] : '',
        amountFen: readInt(item['amountFen']) ?? 0,
        creditAmount: readInt(item['creditAmount']) ?? 0,
        status: typeof item['status'] === 'string' ? item['status'] : '',
        platform: typeof item['platform'] === 'string' ? item['platform'] : '',
        createdAt: item['createdAt'] ?? null,
    }))
    return { total: readInt(data['total']) ?? items.length, items }
}

/** 查询当前订阅：未订阅时 found=false */
export async function getSubscription(identity: IdentityScope): Promise<SubscriptionDto> {
    await assertIdentityCurrent(identity)
    const data = await callRpcObject('cb_billing_subscription', { p_family_id: identity.familyId })
    if (!readBool(data['found'])) {
        return {
            found: false, planCode: '', status: '', periodStart: null,
            periodEnd: null, creditPerPeriod: 0, autoRenew: false, platform: '',
        }
    }
    const sub = data['subscription']
    const value = typeof sub === 'object' && sub !== null && !Array.isArray(sub)
        ? sub as Record<string, unknown>
        : {}
    return {
        found: true,
        planCode: typeof value['planCode'] === 'string' ? value['planCode'] : '',
        status: typeof value['status'] === 'string' ? value['status'] : '',
        periodStart: value['periodStart'] ?? null,
        periodEnd: value['periodEnd'] ?? null,
        creditPerPeriod: readInt(value['creditPerPeriod']) ?? 0,
        autoRenew: value['autoRenew'] === true,
        platform: typeof value['platform'] === 'string' ? value['platform'] : '',
    }
}
