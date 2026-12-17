/**
 * privacy 域服务：隐私数据导出、同意查询/撤回、业务数据删除与账号注销。
 * 复用约定：数据经 cb_privacy_* 参数化 RPC 获取，身份实时校验复用 family 服务；
 * 导出分组与同意类型按白名单收窄，RPC jsonb 结果逐字段读取为 DTO。
 * 关键约束：监护人（owner/parent）才可导出、撤回与删除数据，账号注销仅限 owner；
 * 登录凭据字段由数据库导出函数剔除，服务层不回传原始 RPC 对象。
 */
import { assertIdentityCurrent } from './family'
import { ApiError } from '../lib/errors'
import { callRpcObject, readBool, readInt, readObjectArray } from '../lib/rpc'
import { type IdentityScope } from '../lib/scope'

/** 可撤回的同意类型：与 consent_records 枚举一致 */
const CONSENT_TYPES = [
    'privacy_policy', 'children_rules', 'ai_processing', 'wechat_child_login',
    'credit_terms', 'membership_agreement',
] as const

/** 可导出的分组：与 cb_privacy_export 返回的键一致 */
const EXPORT_GROUPS = [
    'family', 'members', 'children', 'bindings', 'consents', 'tasks', 'submissions',
    'aiScoreLogs', 'pointRecords', 'exchanges', 'advances', 'monthSummary', 'options',
    'aiUsageLogs', 'taskConversations', 'taskMessages', 'creditAccounts', 'creditLedger',
    'creditBatches', 'subscriptions', 'orders', 'refunds', 'aiTasks', 'weeklyReports',
    'weeklyConversations', 'weeklyMessages', 'lessons', 'previews', 'notes',
    'previewQuizzes', 'quizzes', 'libraryDocs', 'libraryItems', 'handwritingCorpus',
    'auditLogs',
] as const

/** 同意状态 DTO */
export interface ConsentDto {
    readonly id: number
    readonly consentType: string
    readonly policyVersion: string
    readonly action: string
    readonly childProfileId: number | null
    readonly createdAt: unknown
}

/** 导出结果：按分组给出数据行，家庭不存在时 found=false */
export interface ExportDto {
    readonly found: boolean
    readonly data: Readonly<Record<string, readonly Record<string, unknown>[]>>
}

/** 判断同意类型是否受支持 */
export function isSupportedConsentType(value: string): boolean {
    return CONSENT_TYPES.some((item): boolean => item === value)
}

/** 从 RPC 结果读取导出分组：只保留白名单键，非数组按空数组处理 */
export function readExportGroups(value: unknown): Record<string, readonly Record<string, unknown>[]> {
    const groups: Record<string, readonly Record<string, unknown>[]> = {}
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        return groups
    }
    const record: Record<string, unknown> = value as Record<string, unknown>
    for (const key of EXPORT_GROUPS) {
        groups[key] = readObjectArray(record[key])
    }
    return groups
}

/** 断言监护人身份：孩子不得行使批量数据权利 */
function assertGuardian(identity: IdentityScope): void {
    if (identity.role !== 'owner' && identity.role !== 'parent') {
        throw new ApiError('FORBIDDEN', '需要监护人权限')
    }
}

/** 断言家庭所有者：注销仅限 owner */
function assertOwner(identity: IdentityScope): void {
    if (identity.role !== 'owner') {
        throw new ApiError('FORBIDDEN', '注销账号需要家庭所有者操作')
    }
}

/** 导出本家庭全量数据 */
export async function exportData(identity: IdentityScope): Promise<ExportDto> {
    await assertIdentityCurrent(identity)
    assertGuardian(identity)
    const data = await callRpcObject('cb_privacy_export', { p_family_id: identity.familyId })
    if (!readBool(data['found'])) {
        return { found: false, data: {} }
    }
    return { found: true, data: readExportGroups(data['data']) }
}

/** 查询各同意类型的最新状态 */
export async function listConsents(identity: IdentityScope): Promise<{ readonly items: readonly ConsentDto[] }> {
    await assertIdentityCurrent(identity)
    assertGuardian(identity)
    const data = await callRpcObject('cb_privacy_consent_list', { p_family_id: identity.familyId })
    const items = readObjectArray(data['items']).map((item): ConsentDto => ({
        id: readInt(item['id']) ?? 0,
        consentType: typeof item['consentType'] === 'string' ? item['consentType'] : '',
        policyVersion: typeof item['policyVersion'] === 'string' ? item['policyVersion'] : '',
        action: typeof item['action'] === 'string' ? item['action'] : '',
        childProfileId: readInt(item['childProfileId']),
        createdAt: item['createdAt'] ?? null,
    }))
    return { items }
}

/** 撤回指定类型的同意：追加 withdraw 留痕 */
export async function withdrawConsent(
    identity: IdentityScope,
    consentType: unknown,
    policyVersion: unknown,
): Promise<{ readonly changed: boolean }> {
    await assertIdentityCurrent(identity)
    assertGuardian(identity)
    const type = typeof consentType === 'string' ? consentType : ''
    const version = typeof policyVersion === 'string' ? policyVersion.trim().slice(0, 32) : ''
    if (!isSupportedConsentType(type) || version.length === 0) {
        throw new ApiError('VALIDATION_FAILED', '撤回同意参数无效')
    }
    const data = await callRpcObject('cb_privacy_consent_withdraw', {
        p_family_id: identity.familyId,
        p_member_id: identity.memberId,
        p_consent_type: type,
        p_policy_version: version,
    })
    return { changed: readBool(data['ok']) }
}

/** 执行删除：mode=data 清业务数据保留账号，mode=account 注销并清身份 */
async function applyDelete(identity: IdentityScope, mode: 'data' | 'account'): Promise<{ readonly done: boolean }> {
    await assertIdentityCurrent(identity)
    assertGuardian(identity)
    if (mode === 'account') {
        assertOwner(identity)
    }
    const data = await callRpcObject('cb_privacy_delete', {
        p_family_id: identity.familyId,
        p_mode: mode,
        p_actor_role: identity.role,
    })
    return { done: readBool(data['ok']) }
}

/** 批量删除本家庭业务数据 */
export async function deleteData(identity: IdentityScope): Promise<{ readonly done: boolean }> {
    return applyDelete(identity, 'data')
}

/** 注销账号：删除家庭身份与全量业务数据 */
export async function closeAccount(identity: IdentityScope): Promise<{ readonly done: boolean }> {
    return applyDelete(identity, 'account')
}
