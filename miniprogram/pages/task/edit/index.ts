/**
 * 作业编辑页：布置作业（标题/学科/类型/年级），支持 AI 出题填入描述，保存后跳转详情页提交与评分。
 * 复用约定：表单校验复用 shared/utils/format；创建与出题经 services/task；轮询复用 ai-task-polling 助手。
 * 关键约束：标题为空不允许提交；类型取白名单固定值；出题结果以学生题目文本填入描述，不本地伪造；
 * 页面不直接调用云函数，onUnload 停止轮询。
 */
import { startPolling, stopPolling } from '../../../behaviors/ai-task-polling'
import { confirmAiCost } from '../../../services/cost-confirm'
import { createTask, requestQuestion } from '../../../services/task'
import { isNonEmptyString } from '../../../shared/utils/format'
import { createRequestId } from '../../../utils/request-id'

interface InputChangeEvent {
    readonly detail: { readonly value: string }
}

interface PickerChangeEvent {
    readonly detail: { readonly value: string }
}

/** 可选作业类型 */
const TASK_TYPES = [
    { value: 'composition', label: '作文' },
    { value: 'mindmap', label: '思维导图' },
    { value: 'reading_note', label: '读书笔记' },
] as const

/** AI 出题结果 */
interface QuestionResult {
    readonly stem?: string
    readonly hint?: string
}

Page({
    data: {
        title: '',
        subject: '',
        grade: '',
        content: '',
        typeIndex: 0,
        typeLabels: TASK_TYPES.map((item): string => item.label),
        isSubmitting: false,
        isGenerating: false,
        taskState: { isPolling: false, message: '' },
    },
    onTitleChange(event: InputChangeEvent): void {
        this.setData({ title: event.detail.value })
    },
    onSubjectChange(event: InputChangeEvent): void {
        this.setData({ subject: event.detail.value })
    },
    onGradeChange(event: InputChangeEvent): void {
        this.setData({ grade: event.detail.value })
    },
    onContentInput(event: InputChangeEvent): void {
        this.setData({ content: event.detail.value })
    },
    onTypeChange(event: PickerChangeEvent): void {
        this.setData({ typeIndex: Number(event.detail.value) || 0 })
    },
    async onGenerateQuestion(): Promise<void> {
        if (!await confirmAiCost('ai_question', '作业出题')) return
        this.setData({ isGenerating: true })
        try {
            const type = TASK_TYPES[this.data.typeIndex]?.value ?? 'composition'
            const task = await requestQuestion(
                this.data.subject.trim() || '语文',
                this.data.grade.trim() || '五年级',
                type,
                this.data.content.trim(),
                createRequestId(),
            )
            this.setData({ isGenerating: false })
            if (!task.replayed && task.creditCost > 0) {
                wx.showToast({ title: `本次出题消耗 ${task.creditCost} 点`, icon: 'none' })
            }
            startPolling(this, task.taskId, {
                setTaskState: (state): void => this.setData({ taskState: state }),
                onDone: (value: unknown): void => {
                    const result = value as QuestionResult
                    if (isNonEmptyString(result.stem)) {
                        this.setData({ content: result.stem })
                        wx.showToast({ title: '题目已生成', icon: 'success' })
                    } else {
                        wx.showToast({ title: '生成结果为空', icon: 'none' })
                    }
                },
            })
        } catch (error) {
            this.setData({ isGenerating: false })
            wx.showToast({ title: error instanceof Error ? error.message : '出题失败', icon: 'none' })
        }
    },
    async onSave(): Promise<void> {
        if (!isNonEmptyString(this.data.title)) {
            wx.showToast({ title: '请填写作业标题', icon: 'none' })
            return
        }
        this.setData({ isSubmitting: true })
        try {
            const type = TASK_TYPES[this.data.typeIndex]?.value ?? 'composition'
            const result = await createTask(this.data.title.trim(), type, this.data.subject.trim())
            wx.showToast({ title: '已保存', icon: 'success' })
            wx.redirectTo({ url: `/pages/task/detail/index?id=${result.taskId}` })
        } catch (error) {
            wx.showToast({ title: error instanceof Error ? error.message : '保存失败', icon: 'none' })
        } finally {
            this.setData({ isSubmitting: false })
        }
    },
    onUnload(): void {
        stopPolling(this)
    },
})
