/**
 * 账本 FIFO 与三方对账纯规则测试：覆盖批次占用计划与带方向流水汇总恒等式。
 * 复用约定：只调用 @shared-utils/credit 的纯函数，不访问数据库、环境变量或 RPC。
 * 关键约束：批次不足返回 null；占用计划跳过零/负剩余；对账汇总按方向带符号且与账户快照一致。
 */
import { describe, expect, it } from 'vitest'
import { planBatchAllocations, sumLedgerDeltas, sumRemainingCredits } from '../../packages/shared-utils/credit'

describe('批次 FIFO 占用计划', () => {
    it('按输入顺序跨批次占用，先到期批先用尽', () => {
        const batches = [
            { id: 1, remaining: 30 },
            { id: 2, remaining: 50 },
            { id: 3, remaining: 20 },
        ]
        expect(planBatchAllocations(batches, 60)).toEqual([
            { batchId: 1, amount: 30 },
            { batchId: 2, amount: 30 },
        ])
    })

    it('跳过零与负剩余批次，占用量不超过各批剩余', () => {
        const batches = [
            { id: 1, remaining: 0 },
            { id: 2, remaining: -5 },
            { id: 3, remaining: 10 },
        ]
        expect(planBatchAllocations(batches, 10)).toEqual([{ batchId: 3, amount: 10 }])
    })

    it('剩余不足返回 null，非法金额返回 null', () => {
        expect(planBatchAllocations([{ id: 1, remaining: 5 }], 6)).toBeNull()
        expect(planBatchAllocations([{ id: 1, remaining: 5 }], 0)).toBeNull()
        expect(planBatchAllocations([{ id: 1, remaining: 5 }], -1)).toBeNull()
    })
})

describe('带方向流水汇总与批次剩余', () => {
    it('预扣把可用转冻结，结算减冻结，退回返可用，过期减可用', () => {
        const result = sumLedgerDeltas([
            { direction: 'grant', amount: 100 },
            { direction: 'reserve', amount: 30 },
            { direction: 'debit', amount: 20 },
            { direction: 'refund', amount: 10 },
            { direction: 'expire', amount: 5 },
        ])
        expect(result).toEqual({ balance: 75, frozen: 0 })
    })

    it('账户余额恒等于批次剩余合计', () => {
        const batches = [
            { remaining: 40 },
            { remaining: 25 },
        ]
        expect(sumRemainingCredits(batches)).toBe(65)
    })

    it('忽略非法金额与未知方向', () => {
        const result = sumLedgerDeltas([
            { direction: 'grant', amount: 10 },
            { direction: 'grant', amount: -3 },
            { direction: 'unknown', amount: 100 },
        ])
        expect(result).toEqual({ balance: 10, frozen: 0 })
    })
})
