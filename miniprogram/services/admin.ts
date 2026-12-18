/**
 * 家长中心服务：封装 admin 域的审计、AI 用量、家庭选项与孩子档案停启，供 pkg-admin 页面调用。
 * 复用约定：统一经 services/api 的 callApi，DTO 与后端 admin 服务白名单字段对齐；孩子列表复用 services/family。
 * 关键约束：所有端点在服务端做家长角色校验，前端仅按权限显隐；页面不直接拼 API 路径。
 */
import { callApi } from './api'

/** 审计日志 DTO */
export interface AuditRow {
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
export interface AiUsage {
    readonly project: string
    readonly calls: number
    readonly promptTokens: number
    readonly completionTokens: number
    readonly totalTokens: number
}

/** 家庭选项 DTO */
export interface FamilyOption {
    readonly id: number
    readonly category: string
    readonly key: string
    readonly value: unknown
    readonly updatedAt: unknown
}

/** 审计日志列表 */
export function listAudit(limit = 20, offset = 0): Promise<{
    readonly total: number
    readonly items: readonly AuditRow[]
}> {
    return callApi('admin', 'audit', { limit, offset })
}

/** AI 用量汇总 */
export function listAiUsage(): Promise<{ readonly items: readonly AiUsage[] }> {
    return callApi('admin', 'ai-usage', {})
}

/** 家庭选项列表 */
export function listOptions(category = ''): Promise<{ readonly items: readonly FamilyOption[] }> {
    return callApi('admin', 'options', { category })
}

/** 家庭选项写入 */
export function updateOption(
    category: string,
    key: string,
    value: unknown,
): Promise<{ readonly changed: boolean }> {
    return callApi('admin', 'option-update', { category, key, value })
}

/** 孩子档案列表 */
export function listChildren(): Promise<{ readonly children: readonly {
    readonly id: number
    readonly name: string
    readonly grade: string
    readonly status: string
}[] }> {
    return callApi('admin', 'children', {})
}

/** 孩子档案停启 */
export function setChildStatus(
    childId: number,
    status: 'active' | 'archived',
): Promise<{ readonly changed: boolean }> {
    return callApi('admin', 'child-status', { childId, status })
}
