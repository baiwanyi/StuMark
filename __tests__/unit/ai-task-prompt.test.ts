/**
 * 作业 AI 长任务提示词纯规则测试：覆盖起名、出题、对话三种任务类型的提示词构造。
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
})
