/**
 * api 身份与令牌：签发/校验无状态 JWT（HS256），并从云函数上下文读取微信 OPENID。
 * 复用约定：JWT 签名复用 cloudbaseone/runtime/middleware 的 hmacSha256Hex 与 isEqualDigest（常量时间比较）；
 * OPENID 复用 cloudbaseone/sdk 的 getWechatMiniContext，只从平台上下文取、不接受客户端自报。
 * 关键约束：令牌载荷只含 familyId/memberId/role/tokenVersion/孩子集合与有效期；校验时恒定检查 exp 与 tokenVersion；
 * 密钥只从 lib/config 读取且不写日志；签名分段用 base64url 编码，禁止传入未经验证的算法头。
 */
import { type FamilyRole } from '@shared-types/permissions'
import { hmacSha256Hex, isEqualDigest } from 'cloudbaseone/runtime/middleware'
import { getApiConfig } from './config'
import { ApiError } from './errors'

/** JWT 载荷：身份判定所需的最小声明集合 */
export interface AccessTokenClaims {
    readonly familyId: number
    readonly memberId: number
    readonly role: FamilyRole
    readonly tokenVersion: number
    readonly childIds: readonly number[]
    readonly exp: number
    readonly iat: number
}

/** 签发令牌的输入身份 */
export interface TokenIdentity {
    readonly familyId: number
    readonly memberId: number
    readonly role: FamilyRole
    readonly tokenVersion: number
    readonly childIds: readonly number[]
}

/** base64url 编码：JWT 分段要求无填充且 URL 安全 */
function toBase64Url(input: string): string {
    return Buffer.from(input, 'utf8').toString('base64url')
}

/** base64url 解码 */
function fromBase64Url(input: string): string {
    return Buffer.from(input, 'base64url').toString('utf8')
}

/** 计算 JWT 签名：HMAC-SHA256 覆盖 header.payload */
function sign(headerPayload: string): string {
    return hmacSha256Hex(getApiConfig().jwtSecret, headerPayload)
}

/** 判断未知值是否为 claims 所需的对象形状 */
function isClaimsObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 从对象读取非负整数声明，非法返回 null */
function readNonNegativeInt(source: Record<string, unknown>, key: string): number | null {
    const value = source[key]
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null
}

/** 从对象读取孩子 ID 集合，非法返回 null */
function readChildIds(source: Record<string, unknown>): number[] | null {
    const value = source['childIds']
    if (!Array.isArray(value)) return null
    const ids: number[] = []
    for (const item of value) {
        if (typeof item !== 'number' || !Number.isSafeInteger(item) || item < 0) return null
        ids.push(item)
    }
    return ids
}

/** 解析并校验声明字段完整性 */
function parseClaims(value: unknown): AccessTokenClaims | null {
    if (!isClaimsObject(value)) return null
    const familyId = readNonNegativeInt(value, 'familyId')
    const memberId = readNonNegativeInt(value, 'memberId')
    const tokenVersion = readNonNegativeInt(value, 'tokenVersion')
    const exp = readNonNegativeInt(value, 'exp')
    const iat = readNonNegativeInt(value, 'iat')
    const childIds = readChildIds(value)
    const role = value['role']
    const isRoleValid = role === 'owner' || role === 'parent' || role === 'child'
    if (
        familyId === null || memberId === null || tokenVersion === null
        || exp === null || iat === null || childIds === null || !isRoleValid
    ) {
        return null
    }
    return { familyId, memberId, tokenVersion, exp, iat, childIds, role }
}

/** 签发 access token：固定 HS256 头，载荷写入时间戳与有效期 */
export function issueAccessToken(identity: TokenIdentity): string {
    const now = Math.floor(Date.now() / 1000)
    const claims: AccessTokenClaims = {
        ...identity,
        iat: now,
        exp: now + getApiConfig().jwtTtlSeconds,
    }
    const header = toBase64Url('{"alg":"HS256","typ":"JWT"}')
    const payload = toBase64Url(JSON.stringify(claims))
    const signedInput = `${header}.${payload}`
    return `${signedInput}.${sign(signedInput)}`
}

/** 校验 access token：三段结构、固定算法头、签名恒定比较、未过期；失败抛 VALIDATION_FAILED */
export function verifyAccessToken(token: string): AccessTokenClaims {
    const parts = token.split('.')
    if (parts.length !== 3) {
        throw new ApiError('VALIDATION_FAILED', '登录状态无效')
    }
    const header = parts[0] ?? ''
    const payload = parts[1] ?? ''
    const signature = parts[2] ?? ''
    if (toBase64Url('{"alg":"HS256","typ":"JWT"}') !== header) {
        throw new ApiError('VALIDATION_FAILED', '登录状态无效')
    }
    const expected = sign(`${header}.${payload}`)
    if (!isEqualDigest(signature, expected)) {
        throw new ApiError('VALIDATION_FAILED', '登录状态无效')
    }
    let decoded: unknown
    try {
        decoded = JSON.parse(fromBase64Url(payload)) as unknown
    } catch {
        throw new ApiError('VALIDATION_FAILED', '登录状态无效')
    }
    const claims = parseClaims(decoded)
    if (claims === null || claims.exp <= Math.floor(Date.now() / 1000)) {
        throw new ApiError('VALIDATION_FAILED', '登录已过期，请重新登录')
    }
    return claims
}

/** 从云函数上下文读取微信 OPENID：未注入时返回空串 */
export async function readOpenId(runtimeContext?: unknown): Promise<string> {
    const { getWechatMiniContext } = await import('cloudbaseone/sdk')
    return getWechatMiniContext(runtimeContext).openId
}

/** 断言令牌版本与账户当前版本一致，不一致表示令牌已吊销 */
export function assertTokenVersion(claims: AccessTokenClaims, currentVersion: number): void {
    if (claims.tokenVersion !== currentVersion) {
        throw new ApiError('VALIDATION_FAILED', '登录状态已失效，请重新登录')
    }
}
