/**
 * 跨端 AI 点数类型：账户、批次、流水与积分包 DTO，供小程序展示与云函数接口契约共用。
 * 复用约定：仅声明类型，不包含账本规则；纯函数放 @shared-utils/credit。
 * 关键约束：点数以非负安全整数表示；余额与批次扣减以服务端账本事务为准。
 */

/** AI 点数流水类型 */
export type CreditLedgerType = 'grant' | 'consume' | 'refund' | 'expire' | 'compensate'

/** AI 点数账户视图 */
export interface CreditAccountView {
    readonly childId: string
    readonly balance: number
    readonly updatedAt: string
}

/** AI 点数批次视图 */
export interface CreditBatchView {
    readonly id: string
    readonly childId: string
    readonly amount: number
    readonly remaining: number
    readonly expiresAt: string | null
}

/** AI 点数流水视图 */
export interface CreditLedgerView {
    readonly id: string
    readonly childId: string
    readonly type: CreditLedgerType
    readonly delta: number
    readonly createdAt: string
}

/** 积分包视图 */
export interface CreditPackView {
    readonly id: string
    readonly title: string
    readonly credits: number
    readonly priceFen: number
}
