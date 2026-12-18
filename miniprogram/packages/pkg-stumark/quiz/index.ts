/**
 * 学习中心-智能测验页：等待出题任务、展示题目与倒计时、提交作答并轮询 AI 批改结果。
 * 复用约定：出题与批改经 services/learning 入队并复用 aiTaskPollingBehavior；题目/结果经 services/learning 读写；倒计时复用 countdown 组件。
 * 关键约束：45 分钟限时以服务端 deadlineAt 为准，本地倒计时仅展示；提交后不可重复提交；
 * 批改由服务端入队 quiz_grade 并回写分数，页面提交后轮询该任务，完成后重新加载展示逐题结果。
 */
import { waitForBootstrapped } from '../../../app'
import { startPolling, stopPolling } from '../../../behaviors/ai-task-polling'
import { confirmAiCost } from '../../../services/cost-confirm'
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
    readonly type: string
    readonly stem: string
    readonly options: readonly string[]
    readonly answer: string
    readonly resultText: string
}

/** 展示用逐题批改结果 */
interface DisplayResult {
    readonly questionId: string
    readonly number: number
    readonly correct: boolean
    readonly earned: number
    readonly comment: string
}

/** 从 AI 批改结果对象读取字符串字段 */
function readString(source: Record<string, unknown>, key: string): string {
    const value = source[key]
    return typeof value === 'string' ? value : ''
}

/** 把批改结果数组收窄为展示行 */
function toDisplayResults(value: unknown, questions: readonly DisplayQuestion[]): DisplayResult[] {
    if (!Array.isArray(value)) return []
    return value.filter((item): item is Record<string, unknown> =>
        typeof item === 'object' && item !== null && !Array.isArray(item),
    ).map((item, index): DisplayResult => {
        const questionId = readString(item, 'questionId')
        const number = questions.findIndex((q) => q.id === questionId)
        const earned = typeof item['earned'] === 'number' ? item['earned'] : 0
        return {
            questionId,
            number: number >= 0 ? number + 1 : index + 1,
            correct: item['correct'] === true,
            earned,
            comment: readString(item, 'comment'),
        }
    })
}

Page({
    data: {
        quizId: 0,
        lessonId: 0,
        noteId: 0,
        questions: [] as DisplayQuestion[],
        results: [] as DisplayResult[],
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
            if (!task.replayed && task.creditCost !== undefined && task.creditCost > 0) {
                wx.showToast({ title: `本次出题消耗 ${task.creditCost} 点`, icon: 'none' })
            }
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
                ? (quiz.questions as readonly Record<string, unknown>[]).map((q): DisplayQuestion => ({
                    id: typeof q['id'] === 'string' ? q['id'] : '',
                    type: typeof q['type'] === 'string' ? q['type'] : 'short',
                    stem: typeof q['stem'] === 'string' ? q['stem'] : '',
                    options: Array.isArray(q['options'])
                        ? q['options'].filter((option): option is string => typeof option === 'string')
                        : [],
                    answer: '',
                    resultText: '',
                }))
                : []
            const results = toDisplayResults(quiz.results, questions)
            const resultByQuestion = new Map(results.map((item): [string, DisplayResult] => [item.questionId, item]))
            const decorated = questions.map((q): DisplayQuestion => {
                const result = resultByQuestion.get(q.id)
                return result === undefined
                    ? q
                    : { ...q, resultText: `${result.correct ? '正确' : '错误'} +${result.earned} · ${result.comment}` }
            })
            this.setData({
                quizId,
                questions: decorated,
                results,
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
        if (!await confirmAiCost('quiz_grade', '测验批改')) return
        const answers: QuizAnswer[] = this.data.questions.map((q) => ({ questionId: q.id, answer: q.answer }))
        wx.showLoading({ title: '提交中' })
        try {
            const result = await submitQuiz(this.data.quizId, answers)
            wx.hideLoading()
            this.setData({ isSubmitted: true, status: 'submitted' })
            if (result.timedOut) {
                wx.showToast({ title: '已超时，自动提交', icon: 'none' })
            } else if (result.creditCost !== undefined && result.creditCost > 0) {
                wx.showToast({ title: `本次批改消耗 ${result.creditCost} 点`, icon: 'none' })
            }
            if (result.taskId > 0) {
                startPolling(this, result.taskId, {
                    setTaskState: (state): void => this.setData({ taskState: state }),
                    onDone: (): void => void this.loadQuiz(this.data.quizId),
                }, 'grade')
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
