/**
 * 孩子端 PIN 登录服务：家庭码解析孩子、PIN 校验与失败锁定、签发孩子令牌。
 * 复用约定：数据经 cb_family_resolve_children / cb_auth_pin_* 参数化 RPC，哈希比对复用 lib/pin，
 * 令牌签发复用 lib/auth，限流经 cb_auth_rate_limit_hit 计数（家族码与 PIN 登录分别限流）。
 * 关键约束：家庭码/孩子归属在服务端校验，孩子档案不属于该家庭一律 not found；
 * PIN 明文不写库不回传，失败 5 次锁定 15 分钟由数据库原子完成；限流超限抛 RATE_LIMITED。
 */
import { issueAccessToken } from '../lib/auth'
import { ApiError } from '../lib/errors'
import { isValidPin, verifyPin } from '../lib/pin'
import { callRpcObject, readBool, readInt, readObjectArray } from '../lib/rpc'

/** 家庭码解析限流：10 次 / 10 分钟 */
const RESOLVE_LIMIT = 10
const RESOLVE_WINDOW_SECONDS = 600
/** PIN 登录限流：20 次 / 10 分钟 */
const LOGIN_LIMIT = 20
const LOGIN_WINDOW_SECONDS = 600
/** 锁定判断余量（毫秒）：lockedUntil 与当前时间比较时视为已锁定的缓冲 */
const LOCK_SKEW_MS = 0

/** 孩子概要 DTO */
export interface ResolvedChildDto {
    readonly childProfileId: number
    readonly nickname: string
    readonly grade: string
    readonly hasPin: boolean
}

/** 家庭码解析结果 */
export interface ResolveChildrenResult {
    readonly found: boolean
    readonly children: readonly ResolvedChildDto[]
}

/** 限流计数：超限抛 RATE_LIMITED */
async function checkRateLimit(scope: string, key: string, limit: number, windowSeconds: number): Promise<void> {
    const data = await callRpcObject('cb_auth_rate_limit_hit', {
        p_scope: scope,
        p_key: key,
        p_limit: limit,
        p_window_seconds: windowSeconds,
    })
    if (!readBool(data['allowed'])) {
        throw new ApiError('RATE_LIMITED', '操作过于频繁，请稍后再试')
    }
}

/** 按家庭码解析孩子概要，不含学习数据 */
export async function resolveChildren(familyCode: unknown): Promise<ResolveChildrenResult> {
    const code = typeof familyCode === 'string' ? familyCode.trim() : ''
    if (code.length === 0) {
        throw new ApiError('VALIDATION_FAILED', '请输入家庭码')
    }
    await checkRateLimit('resolve_children', code, RESOLVE_LIMIT, RESOLVE_WINDOW_SECONDS)
    const data = await callRpcObject('cb_family_resolve_children', { p_family_code: code })
    if (!readBool(data['found'])) {
        throw new ApiError('NOT_FOUND', '家庭码无效或已轮换')
    }
    const children = readObjectArray(data['children']).map((item): ResolvedChildDto => ({
        childProfileId: readInt(item['childProfileId']) ?? 0,
        nickname: typeof item['nickname'] === 'string' ? item['nickname'] : '',
        grade: typeof item['grade'] === 'string' ? item['grade'] : '',
        hasPin: readBool(item['hasPin']),
    }))
    return { found: true, children }
}

/** PIN 登录返回：令牌与孩子身份 */
export interface PinLoginResult {
    readonly accessToken: string
    readonly familyId: number
    readonly memberId: number
    readonly role: 'child'
    readonly childProfileId: number
}

/** 从锁定时间字段读取时间戳 */
function readLockTime(value: unknown): number | null {
    if (typeof value !== 'string') return null
    const time = Date.parse(value)
    return Number.isNaN(time) ? null : time
}

/** 孩子端 PIN 登录：家庭码 + 孩子档案 + 6 位 PIN */
export async function loginByPin(
    familyCode: unknown, childProfileId: unknown, pin: unknown,
): Promise<PinLoginResult> {
    const code = typeof familyCode === 'string' ? familyCode.trim() : ''
    const childId = typeof childProfileId === 'number' && Number.isSafeInteger(childProfileId) ? childProfileId : 0
    if (code.length === 0 || childId <= 0 || !isValidPin(pin)) {
        throw new ApiError('VALIDATION_FAILED', '登录参数无效')
    }
    await checkRateLimit('pin_login', code, LOGIN_LIMIT, LOGIN_WINDOW_SECONDS)

    const data = await callRpcObject('cb_auth_pin_lookup', {
        p_family_code: code,
        p_child_profile_id: childId,
    })
    if (!readBool(data['found'])) {
        throw new ApiError('NOT_FOUND', '家庭码或孩子无效，或尚未设置 PIN')
    }
    const lockedUntil = readLockTime(data['lockedUntil'])
    if (lockedUntil !== null && lockedUntil > Date.now() + LOCK_SKEW_MS) {
        throw new ApiError('PIN_LOCKED', 'PIN 已锁定，请 15 分钟后再试')
    }

    const memberId = readInt(data['memberId']) ?? 0
    const pinHash = typeof data['pinHash'] === 'string' ? data['pinHash'] : ''
    const storedVersion = readInt(data['tokenVersion']) ?? 0
    if (!verifyPin(pin, pinHash)) {
        const failData = await callRpcObject('cb_auth_pin_fail', {
            p_member_id: memberId,
            p_now: new Date().toISOString(),
        })
        if (readBool(failData['locked'])) {
            throw new ApiError('PIN_LOCKED', 'PIN 错误次数过多，已锁定 15 分钟')
        }
        const failCount = readInt(failData['failCount']) ?? 0
        throw new ApiError('VALIDATION_FAILED', `PIN 错误，还可尝试 ${Math.max(0, 5 - failCount)} 次`)
    }

    const successData = await callRpcObject('cb_auth_pin_success', {
        p_member_id: memberId,
        p_now: new Date().toISOString(),
    })
    if (!readBool(successData['ok'])) {
        throw new ApiError('INTERNAL_ERROR', '登录失败')
    }
    const familyId = readInt(successData['familyId']) ?? 0
    const tokenVersion = readInt(successData['tokenVersion']) ?? storedVersion
    return {
        accessToken: issueAccessToken({
            familyId,
            memberId,
            role: 'child',
            tokenVersion,
            childIds: [childId],
        }),
        familyId,
        memberId,
        role: 'child',
        childProfileId: childId,
    }
}
