/**
 * family 域服务：微信登录引导（bootstrap）、身份二次校验、孩子列表/添加/停启、家庭码读取与轮换、孩子 PIN 设置。
 * 复用约定：身份读写走 RPC（cb_identity_* / cb_child_*），令牌签发与 OPENID 读取走 lib/auth，
 * 随机家庭码用框架 randomHex，租户范围由 lib/scope 断言。
 * 关键约束：OPENID 只从云函数上下文读取，绝不信任客户端自报身份；令牌版本与账户状态实时查库校验；
 * bootstrap 仅在首次登录注册，重复登录走解析分支；返回 DTO 只含白名单字段。
 */
import { type FamilyRole, type PermissionKey } from '@shared-types/permissions'
import { randomHex } from 'cloudbaseone/runtime/middleware'
import { issueAccessToken, readOpenId } from '../lib/auth'
import { ApiError } from '../lib/errors'
import { assertPermission } from '../lib/permission'
import { hashPin, isValidPin } from '../lib/pin'
import { callRpcObject, readBool, readInt, readObjectArray } from '../lib/rpc'
import { type IdentityScope } from '../lib/scope'

/** 四份协议同意标志 */
export interface ConsentFlags {
    readonly privacyPolicy: boolean
    readonly childrenRules: boolean
    readonly creditTerms: boolean
    readonly membershipAgreement: boolean
}

/** bootstrap 入参 */
export interface BootstrapInput {
    readonly nickname: string
    readonly avatarUrl: string
    readonly privacyVersion: string
    readonly consents: ConsentFlags
}

/** bootstrap 返回：令牌与身份概要 */
export interface BootstrapResult {
    readonly accessToken: string
    readonly familyId: number
    readonly memberId: number
    readonly role: FamilyRole
    readonly childIds: readonly number[]
}

/** 孩子概要 DTO */
export interface ChildDto {
    readonly id: number
    readonly name: string
    readonly grade: string
    readonly status: string
}

/** 解析后的身份记录 */
interface ResolvedIdentity {
    readonly memberId: number
    readonly familyId: number
    readonly role: FamilyRole
    readonly tokenVersion: number
    readonly childIds: readonly number[]
}

/** 从未知值读取孩子 ID 数组，非数组或非法元素剔除 */
function readChildIdArray(value: unknown): number[] {
    if (!Array.isArray(value)) return []
    const ids: number[] = []
    for (const item of value) {
        if (typeof item === 'number' && Number.isSafeInteger(item) && item >= 0) {
            ids.push(item)
        }
    }
    return ids
}

/** 从 RPC 结果读取身份；found=false 返回 null */
function readResolvedIdentity(data: Record<string, unknown>): ResolvedIdentity | null {
    if (!readBool(data['found'])) return null
    const memberId = readInt(data['memberId'])
    const familyId = readInt(data['familyId'])
    const tokenVersion = readInt(data['tokenVersion'])
    const role = data['role']
    const childIds = readChildIdArray(data['childIds'])
    const isRoleValid = role === 'owner' || role === 'parent' || role === 'child'
    if (memberId === null || familyId === null || tokenVersion === null || !isRoleValid) {
        throw new ApiError('INTERNAL_ERROR', '身份数据异常')
    }
    return { memberId, familyId, role, tokenVersion, childIds }
}

/** 签发令牌并返回 bootstrap 结果 */
function toBootstrapResult(identity: ResolvedIdentity): BootstrapResult {
    return {
        accessToken: issueAccessToken({
            familyId: identity.familyId,
            memberId: identity.memberId,
            role: identity.role,
            tokenVersion: identity.tokenVersion,
            childIds: identity.childIds,
        }),
        familyId: identity.familyId,
        memberId: identity.memberId,
        role: identity.role,
        childIds: identity.childIds,
    }
}

/** 登录后引导：从平台上下文取 OPENID，解析或首次注册，返回令牌与身份 */
export async function bootstrap(input: BootstrapInput, runtimeContext: unknown): Promise<BootstrapResult> {
    const openId = await readOpenId(runtimeContext)
    if (openId.length === 0) {
        throw new ApiError('VALIDATION_FAILED', '无法获取微信身份，请在小程序内打开')
    }
    if (input.privacyVersion.trim().length === 0) {
        throw new ApiError('VALIDATION_FAILED', '请先同意隐私政策')
    }
    const resolvedData = await callRpcObject('cb_identity_resolve', { p_openid: openId })
    const existing = readResolvedIdentity(resolvedData)
    if (existing !== null) {
        return toBootstrapResult(existing)
    }
    const registered = await callRpcObject('cb_identity_bootstrap', {
        p_openid: openId,
        p_unionid: '',
        p_nickname: input.nickname,
        p_privacy_version: input.privacyVersion,
        p_family_code: randomHex(16),
        p_consents: {
            privacy_policy: input.consents.privacyPolicy,
            children_rules: input.consents.childrenRules,
            credit_terms: input.consents.creditTerms,
            membership_agreement: input.consents.membershipAgreement,
        },
    })
    const identity = readResolvedIdentity(registered)
    if (identity === null) {
        throw new ApiError('INTERNAL_ERROR', '注册失败')
    }
    return toBootstrapResult(identity)
}

/** 二次校验令牌版本：版本不一致说明令牌已吊销 */
export async function assertIdentityCurrent(identity: IdentityScope): Promise<void> {
    const data = await callRpcObject('cb_identity_resolve_by_id', { p_member_id: identity.memberId })
    const version = readInt(data['tokenVersion'])
    const isActive = readBool(data['active'])
    if (!isActive || version === null || version !== identity.tokenVersion) {
        throw new ApiError('VALIDATION_FAILED', '登录状态已失效，请重新登录')
    }
}

/** 查询孩子列表：按家庭与成员可见范围过滤 */
export async function listChildren(identity: IdentityScope): Promise<{ readonly children: readonly ChildDto[] }> {
    await assertIdentityCurrent(identity)
    const data = await callRpcObject('cb_child_list', {
        p_family_id: identity.familyId,
        p_member_id: identity.memberId,
    })
    const children = readObjectArray(data['children']).map((item): ChildDto => ({
        id: readInt(item['id']) ?? 0,
        name: typeof item['name'] === 'string' ? item['name'] : '',
        grade: typeof item['grade'] === 'string' ? item['grade'] : '',
        status: typeof item['status'] === 'string' ? item['status'] : '',
    }))
    return { children }
}

/** 添加孩子：家长专属权限，childId 由服务端生成 */
export async function addChild(
    identity: IdentityScope,
    input: { readonly nickname: string; readonly grade: string; readonly childId: number },
): Promise<{ readonly childId: number }> {
    await assertIdentityCurrent(identity)
    assertPermission(identity.role, 'family:manage' as PermissionKey)
    if (!Number.isSafeInteger(input.childId) || input.childId <= 0 || input.nickname.trim().length === 0) {
        throw new ApiError('VALIDATION_FAILED', '孩子信息无效')
    }
    const data = await callRpcObject('cb_child_add', {
        p_family_id: identity.familyId,
        p_member_id: identity.memberId,
        p_nickname: input.nickname,
        p_grade: input.grade,
        p_child_id: input.childId,
    })
    return { childId: readInt(data['childId']) ?? input.childId }
}

/** 读取当前家庭码：家长专属，供复制给孩子端登录 */
export async function getFamilyCode(identity: IdentityScope): Promise<{ readonly found: boolean; readonly code: string }> {
    await assertIdentityCurrent(identity)
    assertPermission(identity.role, 'family:manage' as PermissionKey)
    const data = await callRpcObject('cb_family_code_get', { p_family_id: identity.familyId })
    return {
        found: readBool(data['found']),
        code: typeof data['code'] === 'string' ? data['code'] : '',
    }
}

/** 为孩子设置或重置 6 位 PIN：家长专属，哈希在服务端生成，重置会递增令牌版本使旧令牌失效 */
export async function setChildPin(
    identity: IdentityScope,
    input: { readonly childId: number; readonly nickname: string; readonly pin: unknown },
): Promise<{ readonly ok: boolean; readonly memberId: number | null }> {
    await assertIdentityCurrent(identity)
    assertPermission(identity.role, 'family:manage' as PermissionKey)
    if (!Number.isSafeInteger(input.childId) || input.childId <= 0 || !isValidPin(input.pin)) {
        throw new ApiError('VALIDATION_FAILED', 'PIN 必须为 6 位数字且孩子信息有效')
    }
    const data = await callRpcObject('cb_child_pin_set', {
        p_family_id: identity.familyId,
        p_child_profile_id: input.childId,
        p_nickname: input.nickname,
        p_pin_hash: hashPin(input.pin),
    })
    return {
        ok: readBool(data['ok']),
        memberId: readInt(data['memberId']),
    }
}

/** 轮换家庭码：家长专属，新码由服务端生成，旧码立即失效且孩子端需凭新码重新登录 */
export async function rotateFamilyCode(identity: IdentityScope): Promise<{ readonly found: boolean; readonly code: string }> {
    await assertIdentityCurrent(identity)
    assertPermission(identity.role, 'family:manage' as PermissionKey)
    const data = await callRpcObject('cb_family_code_rotate', {
        p_family_id: identity.familyId,
        p_member_id: identity.memberId,
        p_new_code: randomHex(16),
    })
    return {
        found: readBool(data['found']),
        code: typeof data['code'] === 'string' ? data['code'] : '',
    }
}
