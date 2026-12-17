/**
 * 家庭服务：封装 family 域的孩子添加接口，供家长中心绑定孩子页调用。
 * 复用约定：统一经 services/api 的 callApi；孩子列表由 services/admin 提供，本服务只承载写操作。
 * 关键约束：childId 由客户端生成正整数，服务端校验归属与角色；页面不直接拼 API 路径。
 */
import { callApi } from './api'

/** 添加孩子：返回新孩子档案 ID */
export function addChild(
    nickname: string,
    grade: string,
    childId: number,
): Promise<{ readonly childId: number }> {
    return callApi('family', 'child-add', { nickname, grade, childId })
}

/** 孩子概要：家庭码解析结果 */
export interface ResolvedChild {
    readonly childProfileId: number
    readonly nickname: string
    readonly grade: string
    readonly hasPin: boolean
}

/** 按家庭码解析孩子概要 */
export function resolveChildren(familyCode: string): Promise<{
    readonly found: boolean
    readonly children: readonly ResolvedChild[]
}> {
    return callApi('auth', 'resolve-children', { familyCode })
}

/** 读取当前家庭码 */
export function getFamilyCode(): Promise<{ readonly found: boolean; readonly code: string }> {
    return callApi('family', 'code', {})
}

/** 轮换家庭码：旧码立即失效，孩子端须凭新码重新登录 */
export function rotateFamilyCode(): Promise<{ readonly found: boolean; readonly code: string }> {
    return callApi('family', 'code-rotate', {})
}

/** 家长为孩子设置或重置 6 位 PIN */
export function setChildPin(childId: number, nickname: string, pin: string): Promise<{
    readonly ok: boolean
    readonly memberId: number | null
}> {
    return callApi('family', 'child-pin', { childId, nickname, pin })
}

/** 当前成员可见的孩子档案：家长为全部绑定孩子，孩子为自身 */
export interface VisibleChild {
    readonly id: number
    readonly name: string
    readonly grade: string
    readonly status: string
}

/** 读取可见孩子列表：作为孩子切换器的数据源 */
export function listVisibleChildren(): Promise<{ readonly children: readonly VisibleChild[] }> {
    return callApi('family', 'children', {})
}

/** 家长凭孩子 PIN 换取代操作票据 */
export function issueActAs(childId: number, pin: string): Promise<{
    readonly ticket: string
    readonly childId: number
    readonly expiresAt: number
}> {
    return callApi('family', 'act-as-issue', { childId, pin }, { skipActAs: true })
}

/** 撤销代操作票据 */
export function revokeActAs(ticket: string): Promise<{ readonly revoked: boolean }> {
    return callApi('family', 'act-as-revoke', { ticket }, { skipActAs: true })
}
