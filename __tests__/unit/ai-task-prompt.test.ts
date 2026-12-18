/**
 * AI 长任务提示词纯规则测试：覆盖作业起名/出题/对话与周报分析/对话的提示词构造。
 * 复用约定：直接导入 jobs/lib/ai 的 buildInstruction 纯函数，不访问 SDK、配置或网络。
 * 关键约束：提示词包含任务要素并要求 JSON 输出；出题区分学科年级类型，对话携带历史；
 * 不验证模型真实响应，仅验证提示词构造这一确定性环节。
 */
import { describe, expect, it } from 'vitest'
import { buildInstruction } from '../../cloudfunctions/jobs/lib/ai'

describe('作业 AI 任务提示词', () => {
    it('起名提示词含学科、内容与 JSON 要求', () => {
        const text = buildInstruction('task_name', { subject: '语文', content: '记一件难忘的事' })
        expect(text).toContain('title')
        expect(text).toContain('语文')
        expect(text).toContain('记一件难忘的事')
        expect(text).toContain('JSON')
    })

    it('出题提示词含学科、年级、类型与题目字段', () => {
        const text = buildInstruction('task_question', {
            subject: '数学', grade: '五年级', type: 'composition', content: '分数运算',
        })
        expect(text).toContain('stem')
        expect(text).toContain('数学')
        expect(text).toContain('五年级')
        expect(text).toContain('分数运算')
    })

    it('对话提示词携带最近历史并要求 JSON 回复', () => {
        const text = buildInstruction('task_chat', {
            content: '这段怎么写',
            history: ['user: 怎么写开头', 'assistant: 先交代时间地点'],
        })
        expect(text).toContain('reply')
        expect(text).toContain('这段怎么写')
        expect(text).toContain('怎么写开头')
        expect(text).toContain('先交代时间地点')
    })

    it('缺省字段使用默认值不抛错', () => {
        expect(buildInstruction('task_name', {})).toContain('语文')
        expect(buildInstruction('task_question', {})).toContain('五年级')
        expect(buildInstruction('task_chat', {})).toContain('reply')
    })

    it('周报分析提示词含四个分析字段与周报内容', () => {
        const text = buildInstruction('weekly_analyze', { content: '本周学会了分数运算' })
        expect(text).toContain('praise')
        expect(text).toContain('difficulties')
        expect(text).toContain('goalSuggestions')
        expect(text).toContain('evaluation')
        expect(text).toContain('本周学会了分数运算')
        expect(text).toContain('JSON')
    })

    it('周报对话提示词携带历史与周报内容并要求 JSON 回复', () => {
        const text = buildInstruction('weekly_chat', {
            content: 'SMART: specific: 每天练题',
            history: ['user: 目标怎么定', 'assistant: 先定小目标'],
        })
        expect(text).toContain('reply')
        expect(text).toContain('每天练题')
        expect(text).toContain('目标怎么定')
        expect(text).toContain('先定小目标')
    })

    it('周报对话缺省历史不抛错', () => {
        expect(buildInstruction('weekly_chat', {})).toContain('reply')
    })

    it('出题提示词要求 20 题与题型分值字段', () => {
        const text = buildInstruction('quiz_generate', { content: '分数通分的心得' })
        expect(text).toContain('20 道')
        expect(text).toContain('score')
        expect(text).toContain('分数通分的心得')
    })

    it('批改提示词携带心得依据、题目、作答并要求逐题结果', () => {
        const text = buildInstruction('quiz_grade', {
            content: '分数通分的心得原文',
            questions: [{ id: 'q1', stem: '1/2 + 1/3', score: 5 }],
            answers: [{ questionId: 'q1', answer: '5/6' }],
        })
        expect(text).toContain('分数通分的心得原文')
        expect(text).toContain('1/2 + 1/3')
        expect(text).toContain('5/6')
        expect(text).toContain('results')
        expect(text).toContain('score')
        expect(text).toContain('JSON')
    })

    it('批改提示词缺省题目与作答不抛错', () => {
        expect(buildInstruction('quiz_grade', {})).toContain('results')
    })
})
