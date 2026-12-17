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

/** 批次 FIFO 分配项：目标批次 ID 与从该批占用的点数 */
export interface BatchAllocation {
    readonly batchId: number
    readonly amount: number
}

/**
 * 按 FIFO（到期时间升序、同到期按 ID 升序）生成批次占用计划。
 * batches 须已按 expiresAt/id 升序排列；剩余不足时返回 null 表示占用失败。
 */
export function planBatchAllocations(
    batches: readonly { readonly id: number; readonly remaining: number }[],
    amount: number,
): readonly BatchAllocation[] | null {
    if (!isValidCreditAmount(amount) || amount === 0) return null
    const plan: BatchAllocation[] = []
    let need = amount
    for (const batch of batches) {
        if (need <= 0) break
        if (batch.remaining <= 0) continue
        const take = Math.min(batch.remaining, need)
        plan.push({ batchId: batch.id, amount: take })
        need -= take
    }
    return need === 0 ? plan : null
}

/** 带方向汇总流水：返回可用余额净变化与冻结额净变化，供对账恒等式校验 */
export function sumLedgerDeltas(
    records: readonly { readonly direction: string; readonly amount: number }[],
): { readonly balance: number; readonly frozen: number } {
    let balance = 0
    let frozen = 0
    for (const record of records) {
        if (!isValidCreditAmount(record.amount)) continue
        switch (record.direction) {
            case 'grant':
            case 'topup':
            case 'trial':
            case 'compensation':
            case 'adjust':
                balance += record.amount
                break
            case 'refund':
                balance += record.amount
                frozen -= record.amount
                break
            case 'reserve':
                balance -= record.amount
                frozen += record.amount
                break
            case 'debit':
                frozen -= record.amount
                break
            case 'expire':
                balance -= record.amount
                break
            default:
                break
        }
    }
    return { balance, frozen }
}
