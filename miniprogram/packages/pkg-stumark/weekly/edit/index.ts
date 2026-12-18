/**
 * 成长周报-编辑页：填写结构化表单与 SMART 五维，保存后入队 AI 分析并展示结果。
 * 复用约定：保存经 services/learning 的 saveWeekly/analyzeWeekly，轮询复用 aiTaskPollingBehavior；表单结构与 shared/types/weekly 对齐。
 * 关键约束：四段描述至少填一段才可保存；分析由 AI 任务生成，失败只展示中文提示；SMART 完整性由 shared/utils/weekly 在前端预校验提示。
 */
import { waitForBootstrapped } from '../../../../app'
import { startPolling, stopPolling } from '../../../../behaviors/ai-task-polling'
import { confirmAiCost } from '../../../../services/cost-confirm'
import {
    analyzeWeekly, chatWeekly, getWeekly, listWeeklyMessages, saveWeekly,
} from '../../../../services/learning'
import { isWeeklyFormFilled, smartGoalScore, type SmartLike } from '../../../../shared/utils/weekly'
import { createRequestId } from '../../../../utils/request-id'

/** 对话展示项 */
interface ChatRow {
    readonly id: number
    readonly role: string
    readonly content: string
    readonly mine: boolean
}

/** 页面 query 参数 */
interface EditQuery {
    readonly reportId?: string
    readonly year?: string
    readonly weekNumber?: string
}

/** 表单数据：与 WeeklyForm 对齐的扁平结构 */
interface FormData {
    learned: string
    problems: string
    weakPoints: string
    achievements: string
    improvement: string
    specific: string
    measurable: string
    achievable: string
    relevant: string
    timeBound: string
}

const EMPTY_FORM: FormData = {
    learned: '', problems: '', weakPoints: '', achievements: '', improvement: '',
    specific: '', measurable: '', achievable: '', relevant: '', timeBound: '',
}

Page({
    data: {
        reportId: 0,
        year: 0,
        weekNumber: 0,
        form: { ...EMPTY_FORM } as FormData,
        analysis: null as unknown,
        smartScore: 0,
        isSaving: false,
        taskState: { isPolling: false, message: '' },
        messages: [] as ChatRow[],
        chatInput: '',
        isChatting: false,
        chatState: { isPolling: false, message: '' },
    },
    async onLoad(query: EditQuery): Promise<void> {
        await waitForBootstrapped()
        const reportId = Number(query.reportId ?? 0)
        if (reportId > 0) {
            this.setData({ reportId })
            await this.loadReport(reportId)
            return
        }
        const year = Number(query.year ?? 0)
        const weekNumber = Number(query.weekNumber ?? 0)
        if (!Number.isSafeInteger(year) || !Number.isSafeInteger(weekNumber)) {
            wx.showToast({ title: '周报参数无效', icon: 'none' })
            return
        }
        this.setData({ year, weekNumber })
    },
    async loadReport(reportId: number): Promise<void> {
        try {
            const report = await getWeekly(reportId)
            if (!report.found) return
            const form = report.form
            const smart: SmartLike | undefined = form?.smartGoal
            this.setData({
                year: report.year ?? 0,
                weekNumber: report.weekNumber ?? 0,
                analysis: report.analysis ?? null,
                form: {
                    learned: form?.learned ?? '',
                    problems: form?.problems ?? '',
                    weakPoints: form?.weakPoints ?? '',
                    achievements: form?.achievements ?? '',
                    improvement: form?.improvement ?? '',
                    specific: smart?.specific ?? '',
                    measurable: smart?.measurable ?? '',
                    achievable: smart?.achievable ?? '',
                    relevant: smart?.relevant ?? '',
                    timeBound: smart?.timeBound ?? '',
                },
            })
        } catch {
            // 加载失败时保留空表单
        }
        await this.loadMessages(reportId)
    },
    async loadMessages(reportId: number): Promise<void> {
        try {
            const result = await listWeeklyMessages(reportId)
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
    onFieldInput(event: { readonly currentTarget: { readonly dataset: { readonly field: string } }; readonly detail: { readonly value: string } }): void {
        const field = event.currentTarget.dataset.field
        this.setData({ [`form.${field}`]: event.detail.value })
    },
    /** 构造提交表单并刷新 SMART 分数 */
    buildForm(): { form: import('../../../../shared/types/weekly').WeeklyForm; score: number } {
        const f = this.data.form
        const smartGoal = {
            specific: f.specific, measurable: f.measurable, achievable: f.achievable,
            relevant: f.relevant, timeBound: f.timeBound,
        }
        const score = smartGoalScore(smartGoal)
        return {
            form: {
                learned: f.learned, problems: f.problems, weakPoints: f.weakPoints,
                achievements: f.achievements, improvement: f.improvement, smartGoal,
            },
            score,
        }
    },
    async onSave(): Promise<void> {
        const { form, score } = this.buildForm()
        if (!isWeeklyFormFilled(form)) {
            wx.showToast({ title: '四段描述至少填写一段', icon: 'none' })
            return
        }
        this.setData({ isSaving: true, smartScore: score })
        try {
            const saved = await saveWeekly(this.data.year, this.data.weekNumber, form, createRequestId())
            this.setData({ reportId: saved.reportId, isSaving: false })
            if (!await confirmAiCost('weekly_analyze', '周报分析')) {
                wx.showToast({ title: '周报已保存，未执行 AI 分析', icon: 'none' })
                return
            }
            const task = await analyzeWeekly(saved.reportId, createRequestId())
            if (!task.replayed && task.creditCost !== undefined && task.creditCost > 0) {
                wx.showToast({ title: `本次分析消耗 ${task.creditCost} 点`, icon: 'none' })
            }
            startPolling(this, task.taskId, {
                setTaskState: (state): void => this.setData({ taskState: state }),
                onDone: (result: unknown): void => {
                    this.setData({ analysis: result })
                    void this.loadReport(saved.reportId)
                },
            }, 'analyze')
        } catch (error) {
            this.setData({ isSaving: false })
            wx.showToast({ title: error instanceof Error ? error.message : '保存失败', icon: 'none' })
        }
    },
    onChatInput(event: { readonly detail: { readonly value: string } }): void {
        this.setData({ chatInput: event.detail.value })
    },
    async onSendChat(): Promise<void> {
        const reportId = this.data.reportId
        const content = this.data.chatInput.trim()
        if (reportId <= 0 || content.length === 0 || this.data.isChatting) return
        if (!await confirmAiCost('weekly_chat', '周报对话')) return
        this.setData({ chatInput: '', isChatting: true })
        try {
            const task = await chatWeekly(reportId, content, createRequestId())
            if (!task.replayed && task.creditCost !== undefined && task.creditCost > 0) {
                wx.showToast({ title: `本次对话消耗 ${task.creditCost} 点`, icon: 'none' })
            }
            startPolling(this, task.taskId, {
                setTaskState: (state): void => this.setData({
                    chatState: state,
                    ...(state.isPolling ? {} : { isChatting: false }),
                }),
                onDone: (): void => {
                    void this.loadMessages(reportId)
                    this.setData({ isChatting: false })
                },
            }, 'chat')
        } catch (error) {
            this.setData({ isChatting: false })
            wx.showToast({ title: error instanceof Error ? error.message : '发送失败', icon: 'none' })
        }
    },
    onUnload(): void {
        stopPolling(this)
    },
})
