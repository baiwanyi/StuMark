/**
 * 作业详情页：加载作业与最新提交，支持提交内容、请求 AI 评分并轮询评分结果。
 * 复用约定：数据经 services/task 的 getTask/submitTask/requestGrade；轮询复用 ai-task-polling 助手；
 * 请求标识复用 utils/request-id，评分结果含成长积分变化由后端落库后重新加载详情。
 * 关键约束：仅 pending 作业可提交、仅 submitted 作业可评分；AI 失败后端自动退点，前端不本地伪造评分；
 * onUnload 必须停止轮询；页面不直接调用云函数。
 */
import { waitForBootstrapped } from '../../../app'
import { startPolling, stopPolling } from '../../../behaviors/ai-task-polling'
import { getTask, requestGrade, submitTask, type TaskDetail } from '../../../services/task'
import { createRequestId } from '../../../utils/request-id'

interface DetailQuery {
    readonly id?: string
}

/** 作业状态到展示文案 */
const STATUS_TEXT: Readonly<Record<string, string>> = {
    pending: '待提交',
    submitted: '待评分',
    graded: '已评分',
}

Page({
    data: {
        taskId: 0,
        detail: null as TaskDetail | null,
        title: '',
        subject: '',
        statusText: '',
        content: '',
        grade: '',
        aiScore: null as number | null,
        isSubmitting: false,
        isGrading: false,
        errorMessage: '',
        taskState: { isPolling: false, message: '' },
    },
    async onLoad(query: DetailQuery): Promise<void> {
        await waitForBootstrapped()
        const taskId = Number(query.id ?? 0)
        if (!Number.isSafeInteger(taskId) || taskId <= 0) {
            this.setData({ errorMessage: '作业参数无效' })
            return
        }
        this.setData({ taskId })
        await this.loadDetail()
    },
    async loadDetail(): Promise<void> {
        this.setData({ errorMessage: '' })
        try {
            const detail = await getTask(this.data.taskId)
            if (!detail.found || detail.task === null) {
                this.setData({ errorMessage: '作业不存在' })
                return
            }
            this.setData({
                detail,
                title: detail.task.title,
                subject: detail.task.subject,
                statusText: STATUS_TEXT[detail.task.status] ?? detail.task.status,
                content: detail.submission?.content ?? '',
                grade: detail.submission?.grade ?? '',
                aiScore: detail.submission?.aiScore ?? null,
            })
        } catch (error) {
            this.setData({ errorMessage: error instanceof Error ? error.message : '作业加载失败' })
        }
    },
    onContentInput(event: { readonly detail: { readonly value: string } }): void {
        this.setData({ content: event.detail.value })
    },
    async onSubmit(): Promise<void> {
        if (this.data.content.trim().length === 0) {
            wx.showToast({ title: '请先填写提交内容', icon: 'none' })
            return
        }
        this.setData({ isSubmitting: true })
        try {
            const result = await submitTask(this.data.taskId, this.data.content, createRequestId())
            if (result.rejected) {
                wx.showToast({ title: '当前作业不能重复提交', icon: 'none' })
                return
            }
            wx.showToast({ title: result.replayed ? '已提交' : '提交成功', icon: 'success' })
            await this.loadDetail()
        } catch (error) {
            wx.showToast({ title: error instanceof Error ? error.message : '提交失败', icon: 'none' })
        } finally {
            this.setData({ isSubmitting: false })
        }
    },
    async onGrade(): Promise<void> {
        this.setData({ isGrading: true })
        try {
            const task = await requestGrade(this.data.taskId, createRequestId())
            this.setData({ isGrading: false })
            startPolling(this, task.taskId, {
                setTaskState: (state): void => this.setData({ taskState: state }),
                onDone: (): void => {
                    void this.loadDetail()
                },
            })
        } catch (error) {
            this.setData({ isGrading: false })
            wx.showToast({ title: error instanceof Error ? error.message : '评分请求失败', icon: 'none' })
        }
    },
    onBackToList(): void {
        wx.switchTab({ url: '/pages/task/list/index' })
    },
    onUnload(): void {
        stopPolling(this)
    },
})
