/**
 * 订单纯规则：订单状态机、回调签名验签与规范化串、订单号/幂等键构造，供支付账务层复用。
 * 复用约定：加密原语复用 cloudbaseone/runtime/middleware 的 hmacSha256Hex/isEqualDigest/canonicalJson；
 * 本模块只做无副作用计算，不读配置、不访问数据库、不依赖微信平台凭据。
 * 关键约束：状态机只描述合法流转，实际落库由 RPC 条件更新 CAS 保证；验签密钥由调用方传入便于测试；
 * 回调字段拼接规则集中在本模块，平台核定模式后只需调整 buildCallbackCanonical 一处。
 */
import { canonicalJson, hmacSha256Hex, isEqualDigest } from 'cloudbaseone/runtime/middleware'

/** 订单状态：与 orders.status 的 CHECK 约束一致 */
export type OrderStatus = 'created' | 'paid' | 'delivered' | 'failed' | 'refunded' | 'closed'

/** 驱动订单状态变化的事件 */
export type OrderEvent = 'pay' | 'deliver' | 'fail' | 'close' | 'refund'

/** 合法状态流转表 */
const TRANSITIONS: Readonly<Record<OrderStatus, readonly OrderEvent[]>> = {
    created: ['pay', 'fail', 'close'],
    paid: ['deliver', 'refund', 'close'],
    delivered: ['refund'],
    failed: [],
    refunded: [],
    closed: [],
}

/** 事件目标状态 */
const EVENT_TARGET: Readonly<Record<OrderEvent, OrderStatus>> = {
    pay: 'paid',
    deliver: 'delivered',
    fail: 'failed',
    close: 'closed',
    refund: 'refunded',
}

/** 判断事件是否合法；非法返回 null */
export function nextOrderStatus(current: OrderStatus, event: OrderEvent): OrderStatus | null {
    return TRANSITIONS[current].includes(event) ? EVENT_TARGET[event] : null
}

/** 构造回调验签的规范化串：按键名排序后 JSON 序列化，排除 sign 字段 */
export function buildCallbackCanonical(payload: Readonly<Record<string, unknown>>): string {
    const fields: Record<string, unknown> = {}
    for (const key of Object.keys(payload).sort()) {
        if (key === 'sign' || key === 'signature') continue
        fields[key] = payload[key]
    }
    return canonicalJson(fields)
}

/** 校验回调签名：常量时间比较，密钥由调用方传入 */
export function verifyCallbackSign(
    payload: Readonly<Record<string, unknown>>,
    sign: unknown,
    key: string,
): boolean {
    if (typeof sign !== 'string' || sign.length === 0 || key.length === 0) return false
    const expected = hmacSha256Hex(key, buildCallbackCanonical(payload))
    return isEqualDigest(sign, expected)
}

/** 构造下单幂等键：家庭 + 业务标识 + 请求标识 */
export function buildOrderIdempotencyKey(familyId: number, bizId: string, requestId: string): string {
    return `order:${familyId}:${bizId}:${requestId}`
}
