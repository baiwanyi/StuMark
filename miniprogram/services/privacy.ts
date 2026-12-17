/**
 * 隐私行权服务：封装 privacy 域的数据导出、同意管理与注销，供 pkg-admin/privacy 页面调用。
 * 复用约定：统一经 services/api 的 callApi，DTO 与后端 privacy 服务白名单字段对齐。
 * 关键约束：删除与注销为不可逆操作，服务端做角色校验与家庭隔离；前端只发起请求并展示结果。
 */
import { callApi } from './api'

/** 同意状态 DTO */
export interface ConsentItem {
    readonly id: number
    readonly consentType: string
    readonly policyVersion: string
    readonly action: string
    readonly childProfileId: number | null
    readonly createdAt: unknown
}

/** 导出结果：按分组给出数据行 */
export interface ExportResult {
    readonly found: boolean
    readonly data: Readonly<Record<string, readonly Record<string, unknown>[]>>
}

/** 导出本家庭全量数据 */
export function exportMyData(): Promise<ExportResult> {
    return callApi('privacy', 'export', {})
}

/** 查询各同意类型的最新状态 */
export function listConsents(): Promise<{ readonly items: readonly ConsentItem[] }> {
    return callApi('privacy', 'consents', {})
}

/** 撤回指定类型的同意 */
export function withdrawConsent(consentType: string, policyVersion: string): Promise<{ readonly changed: boolean }> {
    return callApi('privacy', 'consent-withdraw', { consentType, policyVersion })
}

/** 批量删除本家庭业务数据 */
export function deleteMyData(): Promise<{ readonly done: boolean }> {
    return callApi('privacy', 'data-delete', {})
}

/** 注销账号：删除家庭身份与全量业务数据 */
export function closeMyAccount(): Promise<{ readonly done: boolean }> {
    return callApi('privacy', 'account-close', {})
}
