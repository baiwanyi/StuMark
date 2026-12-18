/**
 * 作业详情页：加载作业与提交，支持提交、AI 评分/起名与作业对话，均通过长任务轮询取结果。
 * 复用约定：数据经 services/task 的 getTask、submitTask、request 系列与 listTaskMessages；轮询复用 ai-task-polling 助手；
 * 请求标识复用 utils/request-id；评分与起名结果回写后端后重新加载详情。
 * 关键约束：仅 pending 可提交、仅 submitted 可评分；AI 失败由后端退点，前端不本地伪造结果；
 * 三种 AI 操作串行共用单轮询实例；onUnload 停止轮询；页面不直接调用云函数。
 */
import { waitForBootstrapped } from '../../../app'
import { startPolling, stopPolling } from '../../../behaviors/ai-task-polling'
import { getSelectedChildId } from '../../../services/child-scope'
import { confirmAiCost } from '../../../services/cost-confirm'
import {
    getTask, listTaskMessages, requestChat, requestGrade, requestName, submitTask, type TaskDetail,
} from '../../../services/task'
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

/** 对话消息展示项 */
interface ChatRow {
    readonly id: number
    readonly role: string
    readonly content: string
    readonly mine: boolean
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
        messages: [] as ChatRow[],
        chatInput: '',
        isSubmitting: false,
        isGrading: false,
        isNaming: false,
        isChatting: false,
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
        await Promise.all([this.loadDetail(), this.loadMessages()])
    },
    async loadDetail(): Promise<void> {
        this.setData({ errorMessage: '' })
        try {
            const detail = await getTask(this.data.taskId, getSelectedChildId())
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
    async loadMessages(): Promise<void> {
        try {
            const result = await listTaskMessages(this.data.taskId, getSelectedChildId())
            this.setData({
                messages: result.items.map((item): ChatRow => ({
                    id: item.id,
                    role: item.role,
                    content: item.content,
                    mine: item.role === 'user',
                })),
            })
        } catch {
            // 对话加载失败保留空列表
        }
    },
    onContentInput(event: { readonly detail: { readonly value: string } }): void {
        this.setData({ content: event.detail.value })
    },
    onChatInput(event: { readonly detail: { readonly value: string } }): void {
        this.setData({ chatInput: event.detail.value })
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
        if (!await confirmAiCost('ai_score', '作业评分')) return
        this.setData({ isGrading: true })
        try {
            const task = await requestGrade(this.data.taskId, createRequestId())
            this.setData({ isGrading: false })
            if (!task.replayed && task.creditCost > 0) {
                wx.showToast({ title: `本次评分消耗 ${task.creditCost} 点`, icon: 'none' })
            }
            startPolling(this, task.taskId, {
                setTaskState: (state): void => this.setData({ taskState: state }),
                onDone: (): void => { void this.loadDetail() },
            })
        } catch (error) {
            this.setData({ isGrading: false })
            wx.showToast({ title: error instanceof Error ? error.message : '评分请求失败', icon: 'none' })
        }
    },
    async onName(): Promise<void> {
        const source = this.data.content.trim() || this.data.title.trim()
        if (source.length === 0) {
            wx.showToast({ title: '请先填写作业内容', icon: 'none' })
            return
        }
        if (!await confirmAiCost('ai_name', '作业起名')) return
        this.setData({ isNaming: true })
        try {
            const task = await requestName(this.data.taskId, source, createRequestId())
            this.setData({ isNaming: false })
            if (!task.replayed && task.creditCost > 0) {
                wx.showToast({ title: `本次起名消耗 ${task.creditCost} 点`, icon: 'none' })
            }
            startPolling(this, task.taskId, {
                setTaskState: (state): void => this.setData({ taskState: state }),
                onDone: (): void => { void this.loadDetail() },
            })
        } catch (error) {
            this.setData({ isNaming: false })
            wx.showToast({ title: error instanceof Error ? error.message : '起名请求失败', icon: 'none' })
        }
    },
    async onSendChat(): Promise<void> {
        const text = this.data.chatInput.trim()
        if (text.length === 0) {
            wx.showToast({ title: '请输入对话内容', icon: 'none' })
            return
        }
        if (!await confirmAiCost('ai_chat', '作业对话')) return
        this.setData({ isChatting: true, chatInput: '' })
        try {
            const task = await requestChat(this.data.taskId, text, createRequestId())
            this.setData({ isChatting: false })
            if (!task.replayed && task.creditCost > 0) {
                wx.showToast({ title: `本次对话消耗 ${task.creditCost} 点`, icon: 'none' })
            }
            await this.loadMessages()
            startPolling(this, task.taskId, {
                setTaskState: (state): void => this.setData({ taskState: state }),
                onDone: (): void => { void this.loadMessages() },
            })
        } catch (error) {
            this.setData({ isChatting: false })
            wx.showToast({ title: error instanceof Error ? error.message : '对话请求失败', icon: 'none' })
        }
    },
    onBackToList(): void {
        wx.switchTab({ url: '/pages/task/list/index' })
    },
    onUnload(): void {
        stopPolling(this)
    },
})
