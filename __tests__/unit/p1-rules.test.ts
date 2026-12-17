/**
 * P1 纯规则单元测试：覆盖周报 SMART 完整度、ISO 周次计算与测验限时时间源。
 * 复用约定：共享纯函数经 @shared-utils 别名导入，服务端纯函数直接导入 services，不访问数据库、AI 或环境变量。
 * 关键约束：SMART 五维各 20 分；周次按 ISO-8601（跨年周归 ISO 年）；测验截止为发出时刻加 45 分钟。
 */
import { isoWeekKey, isoWeekNumber, isWeeklyFormFilled, smartGoalScore } from '@shared-utils/weekly'
import { describe, expect, it } from 'vitest'
import { quizDeadlineFrom } from '../../cloudfunctions/api/services/stumark'

/** 构造完整 SMART 目标 */
function fullGoal() {
    return { specific: 'a', measurable: 'b', achievable: 'c', relevant: 'd', timeBound: 'e' }
}

/** 构造填好的周报表单 */
function fullForm() {
    return {
        learned: '学了分数',
        problems: '',
        weakPoints: '',
        achievements: '',
        improvement: '',
        smartGoal: fullGoal(),
    }
}

describe('周报 SMART 完整度', () => {
    it('五维全填 100 分，空目标 0 分，填两维 40 分', () => {
        expect(smartGoalScore(fullGoal())).toBe(100)
        expect(smartGoalScore(null)).toBe(0)
        expect(smartGoalScore({ specific: 'a', measurable: 'b', achievable: '', relevant: '', timeBound: '' })).toBe(40)
    })

    it('空白字符串不计入完整度', () => {
        expect(smartGoalScore({ specific: '  ', measurable: 'b', achievable: '', relevant: '', timeBound: '' })).toBe(20)
    })

    it('周报表单至少填一段描述才算已填写', () => {
        expect(isWeeklyFormFilled(fullForm())).toBe(true)
        expect(isWeeklyFormFilled({ ...fullForm(), learned: '' })).toBe(false)
        expect(isWeeklyFormFilled(null)).toBe(false)
    })
})

describe('ISO 周次', () => {
    it('普通周次计算正确', () => {
        expect(isoWeekNumber(Date.UTC(2026, 0, 8))).toBe(2)
    })

    it('跨年周归到 ISO 年（2027-01-01 属 2026 第 53 周）', () => {
        expect(isoWeekKey(Date.UTC(2027, 0, 1))).toBe('2026-W53')
    })

    it('ISO 短周键补零', () => {
        expect(isoWeekKey(Date.UTC(2026, 0, 8))).toBe('2026-W02')
    })
})

describe('测验限时时间源', () => {
    it('截止时间为发出时刻加 45 分钟', () => {
        const now = Date.UTC(2026, 0, 1, 0, 0, 0)
        expect(quizDeadlineFrom(now) - now).toBe(45 * 60 * 1000)
    })
})
