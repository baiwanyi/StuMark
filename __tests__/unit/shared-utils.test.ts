/**
 * 共享纯函数单元测试：覆盖日期月份键、ISO 格式化与积分/点数校验合计。
 * 复用约定：通过 @shared-utils/* 别名导入，验证 tsconfig 与 vitest 的路径映射一致。
 * 关键约束：只测纯函数，不访问数据库、环境变量或网络。
 */
import { isValidCreditAmount, sumRemainingCredits } from '@shared-utils/credit'
import { toIsoString, toMonthKey } from '@shared-utils/date'
import { maskName } from '@shared-utils/format'
import { isValidGrade, isValidPointsAmount, pointsForGrade, sumPointAmounts } from '@shared-utils/points'
import { describe, expect, it } from 'vitest'

describe('shared-utils', () => {
    it('UTC 月份键与 ISO 时间固定按 UTC 计算', () => {
        expect(toMonthKey(Date.UTC(2026, 11, 17, 23, 59, 59))).toBe('2026-12')
        expect(toMonthKey(Date.UTC(2027, 0, 1, 0, 0, 0))).toBe('2027-01')
        expect(toIsoString(Date.UTC(2026, 0, 1))).toBe('2026-01-01T00:00:00.000Z')
    })

    it('积分与点数校验只接受非负安全整数', () => {
        expect(isValidPointsAmount(0)).toBe(true)
        expect(isValidPointsAmount(-1)).toBe(false)
        expect(isValidPointsAmount(1.5)).toBe(false)
        expect(isValidCreditAmount(10)).toBe(true)
        expect(isValidCreditAmount(Number.NaN)).toBe(false)
        expect(sumPointAmounts([{ amount: 1 }, { amount: 2 }])).toBe(3)
        expect(sumRemainingCredits([{ remaining: 5 }, { remaining: 7 }])).toBe(12)
    })

    it('昵称脱敏保留首字符', () => {
        expect(maskName('小明同学')).toBe('小***')
        expect(maskName('')).toBe('*')
    })

    it('评分等级映射到成长积分，非法等级不通过', () => {
        expect(pointsForGrade('A+')).toBe(50)
        expect(pointsForGrade('B')).toBe(10)
        expect(pointsForGrade('E')).toBe(-50)
        expect(pointsForGrade('A-')).toBeNull()
        expect(pointsForGrade(null)).toBeNull()
        expect(isValidGrade('A')).toBe(true)
        expect(isValidGrade('F')).toBe(false)
    })
})
