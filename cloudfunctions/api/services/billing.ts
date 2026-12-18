/**
 * billing 域服务：套餐/积分包/订单只读查询，道具模式下单与回调发货。
 * 复用约定：读经 cb_billing_* RPC，写经 cb_order_* RPC；分页复用 lib/point 的 normalizePaging；
 * 签名复用 lib/payment 纯函数，sessionKey 经 lib/wechat 的 code2Session 获取；令牌校验复用 family 服务。
 * 关键约束：仅 owner 可下单；价格与点数为冻结快照；发货以平台回调为准，前端成功不作为依据；
 * 回调验签与金额校验在 service 层完成，幂等由 RPC 唯一键与状态机保证；订单强制按家庭过滤。
 */
import { randomHex } from 'cloudbaseone/runtime/middleware'
import { assertIdentityCurrent } from './family'
import { normalizePaging } from './point'
import { getApiConfig } from '../lib/config'
import { ApiError } from '../lib/errors'
import { buildOutTradeNo, buildPaySig, buildUserSignature, type PaySignData } from '../lib/payment'
import { callRpcObject, readBool, readInt, readObjectArray } from '../lib/rpc'
import { type IdentityScope } from '../lib/scope'
import { getSessionKey } from '../lib/wechat'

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

/** 断言 owner 角色：付费入口仅家长可用 */
function assertOwner(identity: IdentityScope): void {
    if (identity.role !== 'owner') throw new ApiError('FORBIDDEN', '仅家长可购买')
}

/** 道具模式下单：校验商品、生成订单、构造虚拟支付签名参数 */
export async function createOrder(
    identity: IdentityScope,
    orderType: 'subscription' | 'topup',
    skuCode: string,
    loginCode: string,
): Promise<{ readonly orderNo: string; readonly payData: Record<string, unknown> }> {
    await assertIdentityCurrent(identity)
    assertOwner(identity)
    if (skuCode.length === 0 || skuCode.length > 32 || loginCode.length === 0) {
        throw new ApiError('VALIDATION_FAILED', '购买参数无效')
    }
    const config = getApiConfig()
    if (config.wxPayOfferId.length === 0 || config.wxPayAppKey.length === 0) {
        throw new ApiError('VALIDATION_FAILED', '虚拟支付配置未就绪')
    }
    let priceFen = 0
    let creditAmount = 0
    if (orderType === 'subscription') {
        const plans = await listPlans(identity)
        const plan = plans.items.find((item): boolean => item.planCode === skuCode)
        if (plan === undefined) throw new ApiError('NOT_FOUND', '套餐不存在')
        priceFen = plan.priceFen
        creditAmount = plan.creditPerPeriod
    } else {
        const packs = await listPacks(identity)
        const pack = packs.items.find((item): boolean => item.skuCode === skuCode)
        if (pack === undefined) throw new ApiError('NOT_FOUND', '积分包不存在')
        priceFen = pack.priceFen
        creditAmount = pack.creditAmount
    }
    const outTradeNo = buildOutTradeNo('SM', Date.now(), randomHex(6))
    const signData: PaySignData = {
        offerId: config.wxPayOfferId,
        buyQuantity: 1,
        env: 0,
        currencyType: 'CNY',
        productId: skuCode,
        goodsPrice: priceFen,
        outTradeNo,
        attach: String(identity.familyId),
    }
    const idempotencyKey = buildOutTradeNo('ORD', identity.familyId, randomHex(8))
    const created = await callRpcObject('cb_order_create', {
        p_family_id: identity.familyId,
        p_order_no: outTradeNo,
        p_order_type: orderType,
        p_sku_code: skuCode,
        p_amount_fen: priceFen,
        p_credit_amount: creditAmount,
        p_idempotency_key: idempotencyKey,
        p_platform: 'wx',
    })
    if (!readBool(created['replayed']) && !readInt(created['orderId'])) {
        throw new ApiError('INTERNAL_ERROR', '订单创建失败')
    }
    const sessionKey = await getSessionKey(loginCode)
    return {
        orderNo: outTradeNo,
        payData: {
            signData,
            mode: 'short_series_goods',
            paySig: buildPaySig(signData, config.wxPayAppKey),
            signature: buildUserSignature(signData, sessionKey),
        },
    }
}

/** 查询订单状态：供前端轮询支付结果 */
export async function getOrder(identity: IdentityScope, orderNo: string): Promise<{ readonly found: boolean; readonly status: string; readonly creditAmount: number }> {
    await assertIdentityCurrent(identity)
    if (orderNo.length === 0 || orderNo.length > 64) throw new ApiError('VALIDATION_FAILED', '订单号无效')
    const data = await callRpcObject('cb_billing_order_get', {
        p_family_id: identity.familyId,
        p_order_no: orderNo,
    })
    if (!readBool(data['found'])) return { found: false, status: '', creditAmount: 0 }
    return {
        found: true,
        status: typeof data['status'] === 'string' ? data['status'] : '',
        creditAmount: readInt(data['creditAmount']) ?? 0,
    }
}

/** 支付回调：验签、金额校验、幂等发货；sign 由回调头传入，payload 为规范化字段 */
export async function notifyPaid(
    payload: Record<string, unknown>,
    sign: unknown,
): Promise<{ readonly ok: boolean }> {
    const config = getApiConfig()
    if (config.wxPayAppKey.length === 0) throw new ApiError('VALIDATION_FAILED', '虚拟支付配置未就绪')
    const { verifyCallbackSign } = await import('../lib/order')
    if (!verifyCallbackSign(payload, sign, config.wxPayAppKey)) {
        throw new ApiError('VALIDATION_FAILED', '回调验签失败')
    }
    const orderNo = typeof payload['outTradeNo'] === 'string' ? payload['outTradeNo'] : ''
    const platformOrderNo = typeof payload['platformOrderNo'] === 'string' ? payload['platformOrderNo'] : ''
    const amountFen = typeof payload['amountFen'] === 'number' ? payload['amountFen'] : 0
    const familyId = typeof payload['familyId'] === 'number' ? payload['familyId'] : 0
    if (orderNo.length === 0 || platformOrderNo.length === 0 || amountFen <= 0 || familyId <= 0) {
        throw new ApiError('VALIDATION_FAILED', '回调参数无效')
    }
    const paid = await callRpcObject('cb_order_mark_paid', {
        p_family_id: familyId, p_order_no: orderNo, p_platform_order_no: platformOrderNo,
        p_amount_fen: amountFen, p_platform: 'wx',
    })
    if (!readBool(paid['ok'])) return { ok: true }
    const periodStart = typeof payload['periodStart'] === 'string' ? payload['periodStart'] : new Date().toISOString()
    const periodEnd = typeof payload['periodEnd'] === 'string' ? payload['periodEnd'] : new Date(Date.now() + 30 * 86400_000).toISOString()
    await callRpcObject('cb_order_deliver', {
        p_family_id: familyId, p_order_no: orderNo,
        p_period_start: periodStart, p_period_end: periodEnd, p_actor_member_id: 0,
    })
    return { ok: true }
}
