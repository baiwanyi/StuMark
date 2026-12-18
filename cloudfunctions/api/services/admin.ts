/**
 * admin 域服务：家长中心的审计日志、AI 用量、家庭选项与孩子档案停启。
 * 复用约定：数据经 cb_admin_* 参数化 RPC 获取，分页复用 lib/point 的 normalizePaging；
 * 孩子列表与添加复用 family 服务，权限矩阵复用 lib/permission，令牌校验复用 family 服务。
 * 关键约束：仅家长角色可访问；孩子停启与选项写入强制 family_id 条件，选项写入由 RPC 留痕；
 * 审计与用量只读且按家庭过滤；返回 DTO 白名单收窄，选项值以 jsonb 原样返回但不暴露其他家庭数据。
 */
import { type PermissionKey } from '@shared-types/permissions'
import { assertIdentityCurrent, listChildren } from './family'
import { normalizePaging } from './point'
import { ApiError } from '../lib/errors'
import { assertPermission } from '../lib/permission'
import { callRpcObject, readBool, readInt, readObjectArray } from '../lib/rpc'
import { type IdentityScope } from '../lib/scope'

/** 审计日志 DTO */
export interface AuditRowDto {
    readonly id: number
    readonly action: string
    readonly resourceType: string
    readonly resourceId: string
    readonly result: string
    readonly reason: string
    readonly actorRole: string
    readonly createdAt: unknown
}

/** AI 用量汇总 DTO */
export interface AiUsageDto {
    readonly project: string
    readonly calls: number
    readonly promptTokens: number
    readonly completionTokens: number
    readonly totalTokens: number
}

/** 家庭选项 DTO */
export interface OptionDto {
    readonly id: number
    readonly category: string
    readonly key: string
    readonly value: unknown
    readonly updatedAt: unknown
}

/** 断言家长管理权限 */
async function assertAdmin(identity: IdentityScope): Promise<void> {
    await assertIdentityCurrent(identity)
    assertPermission(identity.role, 'family:manage' as PermissionKey)
}

/** 审计日志列表 */
export async function listAudit(
    identity: IdentityScope,
    limit: unknown,
    offset: unknown,
): Promise<{ readonly total: number; readonly items: readonly AuditRowDto[] }> {
    await assertAdmin(identity)
    const paging = normalizePaging(limit, offset)
    const data = await callRpcObject('cb_admin_audit_list', {
        p_family_id: identity.familyId,
        p_limit: paging.limit,
        p_offset: paging.offset,
    })
    const items = readObjectArray(data['items']).map((item): AuditRowDto => ({
        id: readInt(item['id']) ?? 0,
        action: typeof item['action'] === 'string' ? item['action'] : '',
        resourceType: typeof item['resourceType'] === 'string' ? item['resourceType'] : '',
        resourceId: typeof item['resourceId'] === 'string' ? item['resourceId'] : '',
        result: typeof item['result'] === 'string' ? item['result'] : '',
        reason: typeof item['reason'] === 'string' ? item['reason'] : '',
        actorRole: typeof item['actorRole'] === 'string' ? item['actorRole'] : '',
        createdAt: item['createdAt'] ?? null,
    }))
    return { total: readInt(data['total']) ?? items.length, items }
}

/** AI 用量汇总 */
export async function listAiUsage(identity: IdentityScope): Promise<{ readonly items: readonly AiUsageDto[] }> {
    await assertAdmin(identity)
    const data = await callRpcObject('cb_admin_ai_usage', { p_family_id: identity.familyId })
    const items = readObjectArray(data['items']).map((item): AiUsageDto => ({
        project: typeof item['project'] === 'string' ? item['project'] : '',
        calls: readInt(item['calls']) ?? 0,
        promptTokens: readInt(item['promptTokens']) ?? 0,
        completionTokens: readInt(item['completionTokens']) ?? 0,
        totalTokens: readInt(item['totalTokens']) ?? 0,
    }))
    return { items }
}

/** 家庭选项列表 */
export async function listOptions(
    identity: IdentityScope,
    category: unknown,
): Promise<{ readonly items: readonly OptionDto[] }> {
    await assertAdmin(identity)
    const filter = typeof category === 'string' ? category.slice(0, 32) : ''
    const data = await callRpcObject('cb_admin_options_list', {
        p_family_id: identity.familyId,
        p_category: filter,
    })
    const items = readObjectArray(data['items']).map((item): OptionDto => ({
        id: readInt(item['id']) ?? 0,
        category: typeof item['category'] === 'string' ? item['category'] : '',
        key: typeof item['key'] === 'string' ? item['key'] : '',
        value: item['value'] ?? null,
        updatedAt: item['updatedAt'] ?? null,
    }))
    return { items }
}

/** 孩子档案列表：复用 family 域 */
export async function children(identity: IdentityScope): Promise<{ readonly children: readonly {
    readonly id: number
    readonly name: string
    readonly grade: string
    readonly status: string
}[] }> {
    await assertAdmin(identity)
    return listChildren(identity)
}

/** 家庭选项写入参数：category/key 非空白且长度受限，value 为合法 JSON 值 */
export function isValidOptionInput(category: string, key: string, value: unknown): boolean {
    const trimmedCategory = category.trim()
    const trimmedKey = key.trim()
    if (trimmedCategory.length === 0 || trimmedCategory.length > 32) return false
    if (trimmedKey.length === 0 || trimmedKey.length > 64) return false
    if (value === null || value === undefined) return false
    if (typeof value === 'number' && !Number.isFinite(value)) return false
    if (typeof value === 'function' || typeof value === 'symbol' || typeof value === 'bigint') return false
    return true
}

/** 家庭选项写入：仅家长角色，按家庭归属与唯一键幂等更新，审计由 RPC 留痕 */
export async function updateOption(
    identity: IdentityScope,
    category: unknown,
    key: unknown,
    value: unknown,
): Promise<{ readonly changed: boolean }> {
    await assertAdmin(identity)
    const normalizedCategory = typeof category === 'string' ? category : ''
    const normalizedKey = typeof key === 'string' ? key : ''
    if (!isValidOptionInput(normalizedCategory, normalizedKey, value)) {
        throw new ApiError('VALIDATION_FAILED', '规则参数无效')
    }
    const data = await callRpcObject('cb_admin_options_upsert', {
        p_family_id: identity.familyId,
        p_member_id: identity.memberId,
        p_category: normalizedCategory.trim(),
        p_key: normalizedKey.trim(),
        p_value: value,
    })
    return { changed: readBool(data['ok']) }
}

/** 孩子档案停启：仅家长角色，状态限 active/archived */
export async function setChildStatus(
    identity: IdentityScope,
    childId: number,
    status: string,
): Promise<{ readonly changed: boolean }> {
    await assertAdmin(identity)
    if (!Number.isSafeInteger(childId) || childId <= 0 || !['active', 'archived'].includes(status)) {
        throw new ApiError('VALIDATION_FAILED', '孩子停启参数无效')
    }
    const data = await callRpcObject('cb_admin_child_status', {
        p_family_id: identity.familyId,
        p_child_id: childId,
        p_status: status,
    })
    return { changed: readBool(data['ok']) }
}
