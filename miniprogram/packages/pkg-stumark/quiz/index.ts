/**
 * 学习中心-智能测验页：等待出题任务、展示 20 题与倒计时、提交作答并回看批改结果。
 * 复用约定：出题经 requestQuiz 入队并复用 aiTaskPollingBehavior；题目/结果经 services/learning 读写；倒计时复用 countdown 组件。
 * 关键约束：45 分钟限时以服务端 deadlineAt 为准，本地倒计时仅展示；提交后不可重复提交；到点由服务端自动判定超时。
 */
import { waitForBootstrapped } from '../../../app'
import { startPolling, stopPolling } from '../../../behaviors/ai-task-polling'
import { getQuiz, requestQuiz, submitQuiz, type QuizAnswer } from '../../../services/learning'
import { createRequestId } from '../../../utils/request-id'

/** 页面 query 参数 */
interface QuizQuery {
    readonly taskId?: string
    readonly lessonId?: string
    readonly noteId?: string
}

/** 展示用题目 */
interface DisplayQuestion {
    readonly id: string
    readonly stem: string
    readonly type: string
    readonly options: readonly string[]
    readonly answer: string
}

Page({
    data: {
        quizId: 0,
        lessonId: 0,
        noteId: 0,
        questions: [] as DisplayQuestion[],
        deadlineAt: 0,
        score: null as number | null,
        status: '',
        isSubmitted: false,
        taskState: { isPolling: false, message: '' },
    },
    async onLoad(query: QuizQuery): Promise<void> {
        await waitForBootstrapped()
        const lessonId = Number(query.lessonId ?? 0)
        const noteId = Number(query.noteId ?? 0)
        this.setData({ lessonId, noteId })
        const taskId = Number(query.taskId ?? 0)
        if (taskId > 0) {
            this.pollQuizTask(taskId)
            return
        }
        if (noteId > 0 && lessonId > 0) {
            await this.startQuiz()
        }
    },
    async startQuiz(): Promise<void> {
        wx.showLoading({ title: '生成测验中' })
        try {
            const task = await requestQuiz(this.data.lessonId, this.data.noteId, createRequestId())
            wx.hideLoading()
            this.pollQuizTask(task.taskId)
        } catch (error) {
            wx.hideLoading()
            wx.showToast({ title: error instanceof Error ? error.message : '出题失败', icon: 'none' })
        }
    },
    /** 轮询出题任务，完成后加载测验 */
    pollQuizTask(taskId: number): void {
        startPolling(this, taskId, {
            setTaskState: (state): void => this.setData({ taskState: state }),
            onDone: (result: unknown): void => this.onQuizReady(result),
        })
    },
    /** 出题任务完成后，从结果中取 quizId 并加载测验 */
    onQuizReady(result: unknown): void {
        const quizId = typeof result === 'object' && result !== null
            ? (result as Record<string, unknown>)['quizId']
            : null
        if (typeof quizId !== 'number' || quizId <= 0) {
            wx.showToast({ title: '测验生成异常，请重试', icon: 'none' })
            return
        }
        void this.loadQuiz(quizId)
    },
    async loadQuiz(quizId: number): Promise<void> {
        try {
            const quiz = await getQuiz(quizId)
            if (!quiz.found) return
            const questions: DisplayQuestion[] = Array.isArray(quiz.questions)
                ? (quiz.questions as DisplayQuestion[]).map((q) => ({ ...q, answer: '' }))
                : []
            this.setData({
                quizId,
                questions,
                deadlineAt: quiz.deadlineAt ?? 0,
                score: quiz.score ?? null,
                status: quiz.status ?? '',
                isSubmitted: quiz.status !== 'pending',
            })
        } catch (error) {
            wx.showToast({ title: error instanceof Error ? error.message : '加载测验失败', icon: 'none' })
        }
    },
    onAnswerInput(event: { readonly currentTarget: { readonly dataset: { readonly qid: string } }; readonly detail: { readonly value: string } }): void {
        const qid = event.currentTarget.dataset.qid
        const questions = this.data.questions.map((q) => q.id === qid ? { ...q, answer: event.detail.value } : q)
        this.setData({ questions })
    },
    async onSubmit(): Promise<void> {
        if (this.data.isSubmitted) return
        const answers: QuizAnswer[] = this.data.questions.map((q) => ({ questionId: q.id, answer: q.answer }))
        wx.showLoading({ title: '提交中' })
        try {
            const result = await submitQuiz(this.data.quizId, answers)
            wx.hideLoading()
            this.setData({ isSubmitted: true, status: 'submitted' })
            if (result.timedOut) {
                wx.showToast({ title: '已超时，自动提交', icon: 'none' })
            }
        } catch (error) {
            wx.hideLoading()
            wx.showToast({ title: error instanceof Error ? error.message : '提交失败', icon: 'none' })
        }
    },
    onUnload(): void {
        stopPolling(this)
    },
})
