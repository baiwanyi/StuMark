/**
 * 积分与兑换服务：封装 point/exchange/quota 域接口，供积分页与点数余额展示调用。
 * 复用约定：统一经 services/api 的 callApi，DTO 与 shared/types/points、credit 对齐；写操作携带 requestId 幂等键。
 * 关键约束：页面不直接拼 API 路径；目标孩子由后端 actAs 决定；点数余额属家庭维度，流水查询同样由服务端过滤。
 */
import { callApi } from './api'

/** 积分流水 DTO：与后端 services/point 的白名单输出一致 */
export interface PointRecordView {
    readonly id: number
    readonly type: string
    readonly amount: number
    readonly reason: string
    readonly ruleName: string
    readonly createdAt: unknown
}

/** 分页结果通用形状 */
interface PagedResult<T> {
    readonly total: number
    readonly items: readonly T[]
}

/** 月度汇总 */
export interface MonthSummary {
    readonly found: boolean
    readonly month: string
    readonly basePoints: number
    readonly totalEarn: number
    readonly totalDeduct: number
    readonly balance: number
}

/** 积分流水分页 */
export function listPoints(limit = 20, offset = 0): Promise<PagedResult<PointRecordView>> {
    return callApi<PagedResult<PointRecordView>>('point', 'list', { limit, offset })
}

/** 月度汇总 */
export function getMonthSummary(month?: string): Promise<MonthSummary> {
    return callApi<MonthSummary>('point', 'summary', month === undefined ? {} : { month })
}

/** 申请兑换 */
export function createExchange(
    itemType: string,
    pointsCost: number,
    detail: string,
    requestId: string,
): Promise<{ readonly exchangeId: number | null; readonly replayed: boolean }> {
    return callApi('exchange', 'create', { itemType, pointsCost, detail, requestId })
}

/** 撤销兑换 */
export function revokeExchange(
    exchangeId: number,
    requestId: string,
): Promise<{ readonly revoked: boolean }> {
    return callApi('exchange', 'revoke', { exchangeId, requestId })
}

/** 申请预支 */
export function createAdvance(
    amount: number,
    installments: number,
    reason: string,
    requestId: string,
): Promise<{ readonly advanceId: number | null; readonly replayed: boolean }> {
    return callApi('exchange', 'advance', { amount, installments, reason, requestId })
}

/** 点数余额 */
export function getCreditBalance(): Promise<{ readonly balance: number; readonly frozen: number; readonly version: number }> {
    return callApi('quota', 'balance', {})
}

/** 点数流水 */
export function listCreditLedger(limit = 20, offset = 0): Promise<PagedResult<{
    readonly id: number
    readonly direction: string
    readonly amount: number
    readonly balanceAfter: number
    readonly bizType: string
    readonly createdAt: unknown
}>> {
    return callApi('quota', 'ledger', { limit, offset })
}
