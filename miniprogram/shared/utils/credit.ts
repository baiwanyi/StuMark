/**
 * 跨端 AI 点数纯函数：点数校验与批次剩余合计，供小程序展示与云函数预检共用。
 * 复用约定：点数以非负安全整数表示；批次扣减顺序、过期与账本写入由服务端负责。
 * 关键约束：不在此实现扣点状态机；规则变更需同步服务端与单测。
 */

/** 判断是否合法点数数量（非负安全整数） */
export function isValidCreditAmount(value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

/** 汇总各批次剩余点数 */
export function sumRemainingCredits(batches: readonly { readonly remaining: number }[]): number {
    return batches.reduce((total, batch) => total + batch.remaining, 0)
}
