/**
 * 账本与积分纯规则单元测试：覆盖方向到余额变更的映射、幂等键稳定性与月结合计。
 * 复用约定：只调用 api/lib 的纯函数（computeLedgerDelta/buildIdempotencyKey/computeMonthSettle 等），
 * 不访问数据库、环境变量或 RPC。
 * 关键约束：发放/预扣/结算/退回/过期的变更量必须精确；月结余额下限为 0；非法金额必须被拒绝。
 */
import { describe, expect, it } from 'vitest'
import {
    buildIdempotencyKey,
    computeLedgerDelta,
    type LedgerDirection,
} from '../../cloudfunctions/api/lib/credit'
import { ApiError } from '../../cloudfunctions/api/lib/errors'
import {
    buildPointIdempotencyKey,
    computeMonthSettle,
    isValidPointChange,
    monthKeyOf,
} from '../../cloudfunctions/api/lib/points'

describe('computeLedgerDelta', () => {
    it('发放类方向只增加可用余额', () => {
        const grants: readonly LedgerDirection[] = ['grant', 'topup', 'trial', 'compensation']
        for (const direction of grants) {
            expect(computeLedgerDelta(direction, 10)).toEqual({ balanceDelta: 10, frozenDelta: 0 })
        }
    })

    it('预扣把可用转入冻结，结算只减冻结，退回返还可用', () => {
        expect(computeLedgerDelta('reserve', 10)).toEqual({ balanceDelta: -10, frozenDelta: 10 })
        expect(computeLedgerDelta('debit', 10)).toEqual({ balanceDelta: 0, frozenDelta: -10 })
        expect(computeLedgerDelta('refund', 10)).toEqual({ balanceDelta: 10, frozenDelta: -10 })
    })

    it('过期只减可用余额', () => {
        expect(computeLedgerDelta('expire', 10)).toEqual({ balanceDelta: -10, frozenDelta: 0 })
    })
})

describe('幂等键', () => {
    it('账本幂等键对字段顺序稳定且区分不同业务', () => {
        expect(buildIdempotencyKey(1, 'ai_score', 'task-9', 'req-1')).toBe(
            buildIdempotencyKey(1, 'ai_score', 'task-9', 'req-1'),
        )
        expect(buildIdempotencyKey(1, 'ai_score', 'task-9', 'req-1')).not.toBe(
            buildIdempotencyKey(1, 'ai_score', 'task-10', 'req-1'),
        )
    })

    it('积分幂等键区分不同孩子与请求', () => {
        const base = buildPointIdempotencyKey(1, 11, 'task_reward', 5, 'task', 'req-1')
        expect(base).toBe(buildPointIdempotencyKey(1, 11, 'task_reward', 5, 'task', 'req-1'))
        expect(base).not.toBe(buildPointIdempotencyKey(1, 12, 'task_reward', 5, 'task', 'req-1'))
        expect(base).not.toBe(buildPointIdempotencyKey(1, 11, 'task_reward', 5, 'task', 'req-2'))
    })
})

describe('积分校验与月结', () => {
    it('积分变动只接受非零安全整数', () => {
        expect(isValidPointChange(1)).toBe(true)
        expect(isValidPointChange(-5)).toBe(true)
        expect(isValidPointChange(0)).toBe(false)
        expect(isValidPointChange(1.5)).toBe(false)
    })

    it('月结分列加减并计算净变化与余额', () => {
        const result = computeMonthSettle({
            basePoints: 500,
            month: '2026-12',
            records: [{ amount: 20 }, { amount: 50 }, { amount: -10 }, { amount: -5 }],
        })
        expect(result).toEqual({
            month: '2026-12',
            totalEarn: 70,
            totalDeduct: 15,
            netChange: 55,
            balance: 555,
        })
    })

    it('月结余额下限为 0，拒绝非法基准分与流水', () => {
        expect(computeMonthSettle({
            basePoints: 10,
            month: '2026-12',
            records: [{ amount: -50 }],
        }).balance).toBe(0)
        expect(() => computeMonthSettle({
            basePoints: -1,
            month: '2026-12',
            records: [],
        })).toThrow(ApiError)
        expect(() => computeMonthSettle({
            basePoints: 10,
            month: '2026-12',
            records: [{ amount: 0 }],
        })).toThrow(ApiError)
    })

    it('monthKeyOf 按 UTC 生成月份键', () => {
        expect(monthKeyOf(Date.UTC(2027, 0, 1))).toBe('2027-01')
    })
})
