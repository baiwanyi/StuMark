/**
 * 微信 code2Session：用 wx.login 的 code 换取 sessionKey，进程内缓存 2 小时。
 * 复用约定：仅用 Node 内置 fetch，配置经 lib/config 的 getApiConfig 读取，不引入第三方请求库。
 * 关键约束：AppId/Secret 缺失时抛明确错误不伪造；code 已被消费或接口报错时抛 VALIDATION_FAILED 类业务错误；
 * sessionKey 只用于虚拟支付用户签名，不写日志、不进响应、不持久化。
 */
import { getApiConfig } from './config'
import { ApiError } from './errors'

/** sessionKey 缓存：code 为键，2 小时有效 */
const SESSION_TTL_MS = 2 * 60 * 60 * 1000
const sessionCache = new Map<string, { readonly key: string; readonly expiresAt: number }>()

/** 用 code 换取 sessionKey（命中缓存直接返回） */
export async function getSessionKey(code: string): Promise<string> {
    const cached = sessionCache.get(code)
    if (cached !== undefined && cached.expiresAt > Date.now()) return cached.key
    const config = getApiConfig()
    if (config.wxAppId.length === 0 || config.wxSecret.length === 0) {
        throw new ApiError('VALIDATION_FAILED', '微信登录凭据未配置')
    }
    const url = `https://api.weixin.qq.com/sns/jscode2session?appid=${encodeURIComponent(config.wxAppId)}&secret=${encodeURIComponent(config.wxSecret)}&js_code=${encodeURIComponent(code)}&grant_type=authorization_code`
    const response = await fetch(url, { signal: AbortSignal.timeout(10_000) })
    if (!response.ok) throw new ApiError('INTERNAL_ERROR', '微信登录服务异常')
    const data: unknown = await response.json()
    if (typeof data !== 'object' || data === null) throw new ApiError('VALIDATION_FAILED', '微信登录返回异常')
    const record = data as Record<string, unknown>
    const sessionKey = record['session_key']
    if (typeof sessionKey !== 'string' || sessionKey.length === 0) {
        throw new ApiError('VALIDATION_FAILED', '登录 code 无效或已过期')
    }
    sessionCache.set(code, { key: sessionKey, expiresAt: Date.now() + SESSION_TTL_MS })
    return sessionKey
}
