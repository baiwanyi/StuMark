/**
 * 积分与兑换服务：封装 point/exchange/quota 域接口，供积分页与点数余额展示调用。
 * 复用约定：统一经 services/api 的 callApi，DTO 与 shared/types/points、credit 对齐；写操作携带 requestId 幂等键。
 * 关键约束：页面不直接拼 API 路径；成长积分读查询可传 childId 切换孩子，服务端按可见集合校验；
 * 点数余额属家庭维度，流水查询同样由服务端过滤。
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

/** 积分流水分页：childId 由家长切换孩子时传入，孩子角色由服务端锁定自身 */
export function listPoints(limit = 20, offset = 0, childId?: number): Promise<PagedResult<PointRecordView>> {
    return callApi<PagedResult<PointRecordView>>('point', 'list', childId === undefined ? { limit, offset } : { limit, offset, childId })
}

/** 月度汇总：childId 由家长切换孩子时传入 */
export function getMonthSummary(month?: string, childId?: number): Promise<MonthSummary> {
    const payload: Record<string, unknown> = {}
    if (month !== undefined) payload['month'] = month
    if (childId !== undefined) payload['childId'] = childId
    return callApi<MonthSummary>('point', 'summary', payload)
}

/** 兑换记录 DTO：与后端 services/exchange 的白名单输出一致 */
export interface ExchangeRecordView {
    readonly id: number
    readonly itemType: string
    readonly pointsCost: number
    readonly detail: string
    readonly status: string
    readonly createdAt: unknown
}

/** 查询兑换记录：childId 由家长切换孩子时传入 */
export function listExchanges(limit = 20, offset = 0, childId?: number): Promise<PagedResult<ExchangeRecordView>> {
    return callApi<PagedResult<ExchangeRecordView>>('exchange', 'list', childId === undefined ? { limit, offset } : { limit, offset, childId })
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

/** 点数批次 DTO */
export interface CreditBatchView {
    readonly id: number
    readonly source: string
    readonly remaining: number
    readonly total: number
    readonly expiresAt: unknown
    readonly expiringSoon: boolean
}

/** 点数批次构成 */
export function listCreditBatches(): Promise<{ readonly items: readonly CreditBatchView[] }> {
    return callApi('quota', 'batches', {})
}

/** 当前生效价目项 DTO */
export interface CreditPriceView {
    readonly actionCode: string
    readonly creditCost: number
    readonly version: string
}

/** 当前生效价目表 */
export function listPrices(): Promise<{ readonly items: readonly CreditPriceView[] }> {
    return callApi('quota', 'prices', {})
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
