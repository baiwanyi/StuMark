/**
 * 虚拟支付签名纯函数：道具模式下单的 signData 构造与 paySig 计算，供 billing 服务复用。
 * 复用约定：HMAC-SHA256 复用 cloudbaseone/runtime/middleware 的 hmacSha256Hex；本模块无副作用、不读配置。
 * 关键约束：signData 字段顺序固定为平台契约顺序，改动会导致验签失败；密钥由调用方传入便于测试；
 * env 固定 0（现网），金额单位全程「分」，outTradeNo 由调用方生成（8–32 位）。
 */
import { hmacSha256Hex } from 'cloudbaseone/runtime/middleware'

/** 道具模式下单签名数据 */
export interface PaySignData {
    readonly offerId: string
    readonly buyQuantity: number
    readonly env: number
    readonly currencyType: string
    readonly productId: string
    readonly goodsPrice: number
    readonly outTradeNo: string
    readonly attach: string
}

/** 按平台契约顺序构造 signData 字符串 */
export function buildSignDataString(data: PaySignData): string {
    return JSON.stringify({
        offerId: data.offerId,
        buyQuantity: data.buyQuantity,
        env: data.env,
        currencyType: data.currencyType,
        productId: data.productId,
        goodsPrice: data.goodsPrice,
        outTradeNo: data.outTradeNo,
        attach: data.attach,
    })
}

/** 计算 paySig：HMAC-SHA256(AppKey, 'requestVirtualPayment&' + signData) */
export function buildPaySig(data: PaySignData, appKey: string): string {
    return hmacSha256Hex(appKey, `requestVirtualPayment&${buildSignDataString(data)}`)
}

/** 计算用户签名：HMAC-SHA256(sessionKey, signData) */
export function buildUserSignature(data: PaySignData, sessionKey: string): string {
    return hmacSha256Hex(sessionKey, buildSignDataString(data))
}

/** 生成订单号：前缀 + 时间戳 + 随机串，保证 8–32 位 */
export function buildOutTradeNo(prefix: string, nowMs: number, randomHex: string): string {
    return `${prefix}${nowMs.toString(36)}${randomHex}`.slice(0, 32)
}
