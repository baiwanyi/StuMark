/**
 * 业务纯规则单元测试：覆盖分页归一化、兑换类型校验、预支还款计算与定时任务时间窗口。
 * 复用约定：只调用 services 与 jobs/lib 中的纯函数，不访问数据库、环境变量或 RPC。
 * 关键约束：分页边界钳制到 1-100、offset 非负；月结/每日/订阅发放按 UTC 窗口判定；月份取上月/当月口径正确。
 */
import { describe, expect, it } from 'vitest'
import { isValidOptionInput } from '../../cloudfunctions/api/services/admin'
import { computeRepayment, isValidExchangeItem } from '../../cloudfunctions/api/services/exchange'
import { isValidCachedHint } from '../../cloudfunctions/api/services/library'
import { normalizePaging } from '../../cloudfunctions/api/services/point'
import {
    currentMonthKey,
    isDailyTaskDue,
    isMonthlySettleDue,
    isReconcileDue,
    previousMonthKey,
} from '../../cloudfunctions/jobs/lib/schedule-rules'

describe('分页归一化', () => {
    it('默认值与边界钳制', () => {
        expect(normalizePaging(undefined, undefined)).toEqual({ limit: 20, offset: 0 })
        expect(normalizePaging(0, -5)).toEqual({ limit: 1, offset: 0 })
        expect(normalizePaging(500, 10)).toEqual({ limit: 100, offset: 10 })
        expect(normalizePaging('20' as unknown, 3)).toEqual({ limit: 20, offset: 3 })
    })
})

describe('家庭选项写入校验', () => {
    it('接受合法的 category/key 与 JSON 值', () => {
        expect(isValidOptionInput('exchange', 'cash_rate', 10)).toBe(true)
        expect(isValidOptionInput('homework', 'grade_rules', { A: 50 })).toBe(true)
        expect(isValidOptionInput('system', 'note', '说明')).toBe(true)
        expect(isValidOptionInput('system', 'enabled', false)).toBe(true)
    })

    it('拒绝空白或超长的 category/key', () => {
        expect(isValidOptionInput('', 'key', 1)).toBe(false)
        expect(isValidOptionInput('category', '', 1)).toBe(false)
        expect(isValidOptionInput('a'.repeat(33), 'key', 1)).toBe(false)
        expect(isValidOptionInput('category', 'k'.repeat(65), 1)).toBe(false)
        expect(isValidOptionInput(' category ', ' key ', 1)).toBe(true)
    })

    it('拒绝非 JSON 值', () => {
        expect(isValidOptionInput('category', 'key', null)).toBe(false)
        expect(isValidOptionInput('category', 'key', undefined)).toBe(false)
        expect(isValidOptionInput('category', 'key', Number.NaN)).toBe(false)
        expect(isValidOptionInput('category', 'key', Number.POSITIVE_INFINITY)).toBe(false)
    })
})

describe('题库思路缓存判定', () => {
    it('接受含非空 hint 字符串或数组的对象', () => {
        expect(isValidCachedHint({ hint: '先通分' })).toBe(true)
        expect(isValidCachedHint({ hint: ['第一步', '第二步'] })).toBe(true)
    })

    it('拒绝空 hint、非对象与非数组值', () => {
        expect(isValidCachedHint(null)).toBe(false)
        expect(isValidCachedHint('直接字符串')).toBe(false)
        expect(isValidCachedHint({ hint: '' })).toBe(false)
        expect(isValidCachedHint({ hint: '   ' })).toBe(false)
        expect(isValidCachedHint({ hint: [] })).toBe(false)
        expect(isValidCachedHint({})).toBe(false)
    })
})

describe('兑换与预支规则', () => {
    it('兑换项只接受娱乐时间与现金', () => {
        expect(isValidExchangeItem('entertainment')).toBe(true)
        expect(isValidExchangeItem('cash')).toBe(true)
        expect(isValidExchangeItem('other')).toBe(false)
    })

    it('还款总额为本金的 1.1 倍并按整数取整', () => {
        expect(computeRepayment(100)).toBe(110)
        expect(computeRepayment(10)).toBe(11)
        expect(computeRepayment(9999)).toBe(10999)
    })
})

describe('定时任务时间窗口', () => {
    it('月结仅在每月 1 日 00:05 UTC 后命中', () => {
        expect(isMonthlySettleDue(Date.UTC(2026, 11, 1, 0, 4))).toBe(false)
        expect(isMonthlySettleDue(Date.UTC(2026, 11, 1, 0, 5))).toBe(true)
        expect(isMonthlySettleDue(Date.UTC(2026, 11, 1, 3, 0))).toBe(true)
        expect(isMonthlySettleDue(Date.UTC(2026, 11, 2, 3, 0))).toBe(false)
    })

    it('每日任务在 03:00 UTC 后命中', () => {
        expect(isDailyTaskDue(Date.UTC(2026, 11, 17, 2, 59))).toBe(false)
        expect(isDailyTaskDue(Date.UTC(2026, 11, 17, 3, 0))).toBe(true)
        expect(isDailyTaskDue(Date.UTC(2026, 11, 17, 20, 0))).toBe(true)
    })

    it('查单补单按 UTC 分钟取模命中', () => {
        expect(isReconcileDue(Date.UTC(2026, 11, 17, 3, 5))).toBe(true)
        expect(isReconcileDue(Date.UTC(2026, 11, 17, 3, 10))).toBe(true)
        expect(isReconcileDue(Date.UTC(2026, 11, 17, 3, 7))).toBe(false)
        expect(isReconcileDue(Date.UTC(2026, 11, 17, 3, 3), 3)).toBe(true)
    })

    it('订阅发放按每日窗口运行且发放周期为当月', () => {
        expect(isDailyTaskDue(Date.UTC(2026, 11, 1, 2, 59))).toBe(false)
        expect(isDailyTaskDue(Date.UTC(2026, 11, 1, 3, 0))).toBe(true)
        expect(currentMonthKey(Date.UTC(2026, 11, 1, 3, 0))).toBe('2026-12')
        expect(currentMonthKey(Date.UTC(2027, 0, 1, 3, 0))).toBe('2027-01')
    })

    it('月份口径：月结取上月、汇总取当月，跨年正确', () => {
        const janFirst = Date.UTC(2027, 0, 1, 1, 0)
        expect(previousMonthKey(janFirst)).toBe('2026-12')
        expect(currentMonthKey(janFirst)).toBe('2027-01')
    })
})
