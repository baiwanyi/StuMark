/**
 * 学习中心-课前预习页：填写导学三部分、保存到后端并入队 AI 分析，轮询展示分析结果。
 * 复用约定：保存经 services/learning 的 savePreview/requestPreviewAnalysis；轮询复用 aiTaskPollingBehavior。
 * 关键约束：导学内容至少填一部分才可保存；完整度由服务端裁决；AI 任务失败只展示中文提示，不本地伪造分析结果。
 */
import { waitForBootstrapped } from '../../../app'
import { startPolling, stopPolling } from '../../../behaviors/ai-task-polling'
import { confirmAiCost } from '../../../services/cost-confirm'
import { getPreview, requestPreviewAnalysis, savePreview, type PreviewForm } from '../../../services/learning'
import { createRequestId } from '../../../utils/request-id'

/** 页面 query 参数 */
interface PreviewQuery {
    readonly lessonId?: string
}

Page({
    data: {
        lessonId: 0,
        form: { content: '', existingKnowledge: '', questions: '' } as PreviewForm,
        analysis: null as unknown,
        completeness: 0,
        isSaving: false,
        taskState: { isPolling: false, message: '' },
    },
    async onLoad(query: PreviewQuery): Promise<void> {
        await waitForBootstrapped()
        const lessonId = Number(query.lessonId ?? 0)
        if (!Number.isSafeInteger(lessonId) || lessonId <= 0) {
            wx.showToast({ title: '课程参数无效', icon: 'none' })
            return
        }
        this.setData({ lessonId })
        await this.loadPreview(lessonId)
    },
    async loadPreview(lessonId: number): Promise<void> {
        try {
            const result = await getPreview(lessonId)
            if (result.found && result.content !== null) {
                this.setData({ form: result.content, analysis: result.analysis, completeness: result.completeness })
            }
        } catch {
            // 读取失败时保留空表单
        }
    },
    onContentInput(event: { readonly detail: { readonly value: string } }): void {
        this.setData({ 'form.content': event.detail.value })
    },
    onKnowledgeInput(event: { readonly detail: { readonly value: string } }): void {
        this.setData({ 'form.existingKnowledge': event.detail.value })
    },
    onQuestionsInput(event: { readonly detail: { readonly value: string } }): void {
        this.setData({ 'form.questions': event.detail.value })
    },
    async onSave(): Promise<void> {
        const form = this.data.form
        if (form.content.trim().length === 0 && form.existingKnowledge.trim().length === 0 && form.questions.trim().length === 0) {
            wx.showToast({ title: '请至少填写一部分导学内容', icon: 'none' })
            return
        }
        this.setData({ isSaving: true })
        try {
            await savePreview(this.data.lessonId, form, this.data.analysis, this.data.completeness)
            if (!await confirmAiCost('preview_analyze', '预习分析')) {
                this.setData({ isSaving: false })
                wx.showToast({ title: '导学已保存，未执行 AI 分析', icon: 'none' })
                return
            }
            const task = await requestPreviewAnalysis(this.data.lessonId, createRequestId())
            this.setData({ isSaving: false })
            if (!task.replayed && task.creditCost !== undefined && task.creditCost > 0) {
                wx.showToast({ title: `本次分析消耗 ${task.creditCost} 点`, icon: 'none' })
            }
            startPolling(this, task.taskId, {
                setTaskState: (state): void => this.setData({ taskState: state }),
                onDone: (result: unknown): void => {
                    this.setData({ analysis: result })
                    void this.loadPreview(this.data.lessonId)
                },
            })
        } catch (error) {
            this.setData({ isSaving: false })
            wx.showToast({ title: error instanceof Error ? error.message : '保存失败', icon: 'none' })
        }
    },
    onUnload(): void {
        stopPolling(this)
    },
})
