/**
 * 作业编辑页：布置作业的表单骨架（标题/学科/题目描述），保存接口在 S3 接入。
 * 复用约定：表单校验复用同步生成的 shared/utils/format；提交后统一通过 services 层调用 api。
 * 关键约束：标题为空不允许提交；不在此直接拼接请求或保存业务数据。
 */
import { isNonEmptyString } from '../../../shared/utils/format'

interface InputChangeEvent {
    readonly detail: {
        readonly value: string
    }
}

Page({
    data: {
        title: '',
        subject: '',
        content: '',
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
    onSave(): void {
        if (!isNonEmptyString(this.data.title)) {
            wx.showToast({ title: '请填写作业标题', icon: 'none' })
            return
        }
        this.setData({ isSubmitting: true })
        wx.showToast({ title: '作业保存接口将在 S3 接入', icon: 'none' })
        this.setData({ isSubmitting: false })
    },
})
