/**
 * 家长代操作票据服务：凭孩子 PIN 签发 30 分钟票据，并统一校验/撤销。
 * 复用约定：PIN 校验复用 lib/pin 与 cb_auth_pin_fail/success 锁定 RPC，票据存取经 cb_act_as_ticket_* RPC，
 * 票据哈希复用框架 sha256Hex、明文用 randomHex；令牌版本与身份校验复用 family 服务。
 * 关键约束：PIN 明文不写库不回传；票据只返回一次、库内仅存哈希；票据归属强制 family_id+actor_member_id，
 * 越界孩子按 NOT_FOUND；票据失效统一抛 ACT_AS_REQUIRED 引导重新验证 PIN。
 */
import { sha256Hex, randomHex } from 'cloudbaseone/runtime/middleware'
import { assertIdentityCurrent } from './family'
import { ApiError } from '../lib/errors'
import { isValidPin, verifyPin } from '../lib/pin'
import { callRpcObject, readBool, readInt } from '../lib/rpc'
import { type IdentityScope, assertChildInScope, buildUserFilter } from '../lib/scope'

/** 票据有效期：30 分钟 */
const TICKET_TTL_MS = 30 * 60 * 1000
/** PIN 锁定判断余量（毫秒） */
const LOCK_SKEW_MS = 0

/** 从锁定时间字段读取时间戳 */
function readLockTime(value: unknown): number | null {
    if (typeof value !== 'string') return null
    const time = Date.parse(value)
    return Number.isNaN(time) ? null : time
}

/** 家长为孩子签发代操作票据：校验孩子的 PIN 与可见归属，成功后返回票据明文与到期时间 */
export async function issueActAsTicket(
    identity: IdentityScope,
    childIdInput: unknown,
    pin: unknown,
): Promise<{ readonly ticket: string; readonly childId: number; readonly expiresAt: number }> {
    await assertIdentityCurrent(identity)
    assertChildInScope(typeof childIdInput === 'number' ? childIdInput : -1, buildUserFilter(identity))
    const childId = childIdInput as number
    if (!isValidPin(pin)) {
        throw new ApiError('VALIDATION_FAILED', 'PIN 必须为 6 位数字')
    }

    const data = await callRpcObject('cb_act_as_pin_lookup', {
        p_family_id: identity.familyId,
        p_child_profile_id: childId,
    })
    if (!readBool(data['found'])) {
        throw new ApiError('NOT_FOUND', '孩子尚未设置 PIN')
    }
    const lockedUntil = readLockTime(data['lockedUntil'])
    if (lockedUntil !== null && lockedUntil > Date.now() + LOCK_SKEW_MS) {
        throw new ApiError('PIN_LOCKED', 'PIN 已锁定，请 15 分钟后再试')
    }

    const pinMemberId = readInt(data['memberId']) ?? 0
    const pinHash = typeof data['pinHash'] === 'string' ? data['pinHash'] : ''
    if (!verifyPin(pin, pinHash)) {
        const fail = await callRpcObject('cb_auth_pin_fail', {
            p_member_id: pinMemberId,
            p_now: new Date().toISOString(),
        })
        if (readBool(fail['locked'])) {
            throw new ApiError('PIN_LOCKED', 'PIN 错误次数过多，已锁定 15 分钟')
        }
        const failCount = readInt(fail['failCount']) ?? 0
        throw new ApiError('VALIDATION_FAILED', `PIN 错误，还可尝试 ${Math.max(0, 5 - failCount)} 次`)
    }
    await callRpcObject('cb_auth_pin_success', {
        p_member_id: pinMemberId,
        p_now: new Date().toISOString(),
    })

    const ticket = randomHex(32)
    const expiresAt = Date.now() + TICKET_TTL_MS
    const issued = await callRpcObject('cb_act_as_ticket_issue', {
        p_family_id: identity.familyId,
        p_actor_member_id: identity.memberId,
        p_child_id: childId,
        p_ticket_hash: sha256Hex(ticket),
        p_expires_at: new Date(expiresAt).toISOString(),
    })
    if (!readBool(issued['ok'])) {
        throw new ApiError('INTERNAL_ERROR', '代操作票据签发失败')
    }
    return { ticket, childId, expiresAt }
}

/** 校验代操作票据并返回目标孩子：票据无效/过期/撤销/越界统一按 ACT_AS_REQUIRED 处理 */
export async function verifyActAsTicket(identity: IdentityScope, ticket: string): Promise<number> {
    const data = await callRpcObject('cb_act_as_ticket_verify', {
        p_family_id: identity.familyId,
        p_actor_member_id: identity.memberId,
        p_ticket_hash: sha256Hex(ticket),
        p_now: new Date().toISOString(),
    })
    if (!readBool(data['ok'])) {
        throw new ApiError('ACT_AS_REQUIRED', '代操作已失效，请重新验证 PIN')
    }
    return readInt(data['childId']) ?? 0
}

/** 撤销代操作票据：幂等，票据无效不报错 */
export async function revokeActAsTicket(identity: IdentityScope, ticket: string): Promise<void> {
    await assertIdentityCurrent(identity)
    if (ticket.length === 0) return
    await callRpcObject('cb_act_as_ticket_revoke', {
        p_family_id: identity.familyId,
        p_actor_member_id: identity.memberId,
        p_ticket_hash: sha256Hex(ticket),
        p_now: new Date().toISOString(),
    })
}
