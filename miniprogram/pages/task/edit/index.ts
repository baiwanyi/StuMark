/**
 * 作业编辑页：布置作业（标题/学科/类型），保存后跳转详情页提交与评分。
 * 复用约定：表单校验复用同步生成的 shared/utils/format；提交经 services/task 的 createTask。
 * 关键约束：标题为空不允许提交；类型取白名单固定值；页面不直接调用云函数或拼接请求。
 */
import { createTask } from '../../../services/task'
import { isNonEmptyString } from '../../../shared/utils/format'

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

Page({
    data: {
        title: '',
        subject: '',
        content: '',
        typeIndex: 0,
        typeLabels: TASK_TYPES.map((item): string => item.label),
        isSubmitting: false,
    },
    onTitleChange(event: InputChangeEvent): void {
        this.setData({ title: event.detail.value })
    },
    onSubjectChange(event: InputChangeEvent): void {
        this.setData({ subject: event.detail.value })
    },
    onContentInput(event: InputChangeEvent): void {
        this.setData({ content: event.detail.value })
    },
    onTypeChange(event: PickerChangeEvent): void {
        this.setData({ typeIndex: Number(event.detail.value) || 0 })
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
})
