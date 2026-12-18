/**
 * 支付账务纯规则单测：覆盖订单状态机、回调验签与规范化串、下单幂等键构造。
 * 复用约定：只调用 api/lib/order 的纯函数与 cloudbaseone 的加密原语，不访问数据库、环境变量或平台凭据。
 * 关键约束：状态机只放行合法流转；验签对篡改/缺失签名返回 false；规范化串与字段顺序无关。
 */
import { hmacSha256Hex } from 'cloudbaseone/runtime/middleware'
import { describe, expect, it } from 'vitest'
import {
    buildCallbackCanonical, buildOrderIdempotencyKey, nextOrderStatus, verifyCallbackSign,
} from '../../cloudfunctions/api/lib/order'

describe('订单状态机', () => {
    it('合法流转返回目标状态', () => {
        expect(nextOrderStatus('created', 'pay')).toBe('paid')
        expect(nextOrderStatus('paid', 'deliver')).toBe('delivered')
        expect(nextOrderStatus('paid', 'refund')).toBe('refunded')
        expect(nextOrderStatus('delivered', 'refund')).toBe('refunded')
        expect(nextOrderStatus('created', 'fail')).toBe('failed')
        expect(nextOrderStatus('paid', 'close')).toBe('closed')
    })

    it('非法流转返回 null', () => {
        expect(nextOrderStatus('created', 'deliver')).toBeNull()
        expect(nextOrderStatus('created', 'refund')).toBeNull()
        expect(nextOrderStatus('delivered', 'pay')).toBeNull()
        expect(nextOrderStatus('refunded', 'refund')).toBeNull()
        expect(nextOrderStatus('failed', 'pay')).toBeNull()
        expect(nextOrderStatus('closed', 'deliver')).toBeNull()
    })
})

describe('回调验签', () => {
    const key = 'test-pay-key'
    const payload = { outTradeNo: 'ORD1', amountFen: 100, status: 'paid', nonce: 'n1' }

    it('规范化串与字段顺序无关且排除签名字段', () => {
        const a = buildCallbackCanonical({ b: 2, a: 1, sign: 'x' })
        const b = buildCallbackCanonical({ a: 1, b: 2, signature: 'y' })
        expect(a).toBe(b)
        expect(a).not.toContain('sign')
    })

    it('正确签名通过校验', () => {
        const sign = hmacSha256Hex(key, buildCallbackCanonical(payload))
        expect(verifyCallbackSign(payload, sign, key)).toBe(true)
    })

    it('篡改字段或签名、缺失签名均拒绝', () => {
        const sign = hmacSha256Hex(key, buildCallbackCanonical(payload))
        expect(verifyCallbackSign({ ...payload, amountFen: 999 }, sign, key)).toBe(false)
        expect(verifyCallbackSign(payload, `${sign}0`, key)).toBe(false)
        expect(verifyCallbackSign(payload, '', key)).toBe(false)
        expect(verifyCallbackSign(payload, 123, key)).toBe(false)
        expect(verifyCallbackSign(payload, sign, '')).toBe(false)
    })
})

describe('订单幂等键', () => {
    it('由家庭、业务标识与请求标识组合', () => {
        expect(buildOrderIdempotencyKey(7, 'plan-pro', 'req-1')).toBe('order:7:plan-pro:req-1')
    })
})
