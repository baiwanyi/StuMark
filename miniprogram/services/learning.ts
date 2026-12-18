/**
 * 学习中心与周报服务：封装 stumark/weekly/ai 域接口，供分包页面按类型化方法调用。
 * 复用约定：统一经 services/api 的 callApi，入参与返回用 shared/types 的 DTO；AI 长任务以 taskId 返回供页面轮询。
 * 关键约束：页面不直接拼 API 路径；写操作携带 requestId 幂等键且目标孩子由后端 actAs 决定；
 * 课程/周报列表读查询可传 childId 切换孩子，服务端按可见集合校验。
 */
import { callApi } from './api'
import {
    type NoteForm, type PreviewForm, type QuizAnswer, type QuizView,
} from '../shared/types/stumark'
import { type WeeklyForm, type WeeklyMessageView, type WeeklyReportView } from '../shared/types/weekly'

export type { NoteForm, PreviewForm, QuizAnswer } from '../shared/types/stumark'

/** 分页结果通用形状 */
interface PagedResult<T> {
    readonly total: number
    readonly items: readonly T[]
}

/** AI 任务入队结果：creditCost 为本次预扣点数，供页面提示消耗 */
interface TaskResult {
    readonly taskId: number
    readonly replayed: boolean
    readonly creditCost?: number
}

/** AI 任务状态 */
export interface AiTaskState {
    readonly found: boolean
    readonly status: string
    readonly result: unknown
    readonly error: string
}

/** 课程概要：后端 lesson 列表 DTO */
export interface LessonSummary {
    readonly id: number
    readonly subject: string
    readonly topic: string
    readonly previewScore: number | null
    readonly noteScore: number | null
    readonly quizScore: number | null
}

/** 周报概要 */
export interface WeeklySummary {
    readonly id: number
    readonly year: number
    readonly weekNumber: number
    readonly hasAnalysis: boolean
}

/** 课程列表：childId 由家长切换孩子时传入 */
export function listLessons(limit = 20, offset = 0, childId?: number): Promise<PagedResult<LessonSummary>> {
    return callApi<PagedResult<LessonSummary>>('stumark', 'lessons', childId === undefined ? { limit, offset } : { limit, offset, childId })
}

/** 创建或更新课程 */
export function upsertLesson(subject: string, topic: string): Promise<{ readonly lessonId: number }> {
    return callApi('stumark', 'lesson-upsert', { subject, topic })
}

/** 保存预习 */
export function savePreview(
    lessonId: number,
    content: PreviewForm,
    analysis: unknown,
    completeness: number,
): Promise<{ readonly previewId: number }> {
    return callApi('stumark', 'preview-save', { lessonId, content, analysis, completeness })
}

/** 读取预习 */
export function getPreview(
    lessonId: number,
): Promise<{ readonly found: boolean; readonly content: PreviewForm | null; readonly analysis: unknown; readonly completeness: number }> {
    return callApi('stumark', 'preview-get', { lessonId })
}

/** 保存学习心得 */
export function saveNote(
    lessonId: number,
    subject: string,
    topic: string,
    content: NoteForm,
    evaluation: unknown,
    completeness: number,
): Promise<{ readonly noteId: number }> {
    return callApi('stumark', 'note-save', { lessonId, subject, topic, content, evaluation, completeness })
}

/** 读取心得 */
export function getNote(
    noteId: number,
): Promise<{ readonly found: boolean; readonly lessonId: number; readonly content: NoteForm | null; readonly evaluation: unknown; readonly completeness: number }> {
    return callApi('stumark', 'note-get', { noteId })
}

/** 请求预习 AI 分析 */
export function requestPreviewAnalysis(lessonId: number, requestId: string): Promise<TaskResult> {
    return callApi('stumark', 'preview-analyze', { lessonId, requestId })
}

/** 请求心得 AI 评估 */
export function requestNoteEvaluation(noteId: number, requestId: string): Promise<TaskResult> {
    return callApi('stumark', 'note-evaluate', { noteId, requestId })
}

/** 请求测验出题 */
export function requestQuiz(lessonId: number, noteId: number, requestId: string): Promise<TaskResult> {
    return callApi('stumark', 'quiz-request', { lessonId, noteId, requestId })
}

/** 提交测验 */
export function submitQuiz(
    quizId: number,
    answers: readonly QuizAnswer[],
): Promise<{ readonly accepted: boolean; readonly timedOut: boolean; readonly taskId: number; readonly creditCost?: number }> {
    return callApi('stumark', 'quiz-submit', { quizId, answers })
}

/** 读取测验 */
export function getQuiz(quizId: number): Promise<{ readonly found: boolean } & Partial<QuizView>> {
    return callApi('stumark', 'quiz-get', { quizId })
}

/** 周报列表：childId 由家长切换孩子时传入 */
export function listWeekly(year: number, limit = 20, offset = 0, childId?: number): Promise<PagedResult<WeeklySummary>> {
    return callApi<PagedResult<WeeklySummary>>('weekly', 'list', childId === undefined ? { year, limit, offset } : { year, limit, offset, childId })
}

/** 保存周报 */
export function saveWeekly(
    year: number,
    weekNumber: number,
    form: WeeklyForm,
    requestId: string,
): Promise<{ readonly reportId: number; readonly smartScore: number }> {
    return callApi('weekly', 'save', { year, weekNumber, ...form, requestId })
}

/** 读取周报详情 */
export function getWeekly(reportId: number): Promise<{ readonly found: boolean } & Partial<WeeklyReportView>> {
    return callApi('weekly', 'get', { reportId })
}

/** 请求周报 AI 分析 */
export function analyzeWeekly(reportId: number, requestId: string): Promise<TaskResult> {
    return callApi('weekly', 'analyze', { reportId, requestId })
}

/** 请求周报 AI 对话回复：入队后由 worker 回写 assistant 消息 */
export function chatWeekly(reportId: number, content: string, requestId: string): Promise<TaskResult> {
    return callApi('weekly', 'chat', { reportId, content, requestId })
}

/** 周报对话消息 */
export function listWeeklyMessages(reportId: number): Promise<{ readonly items: readonly WeeklyMessageView[] }> {
    return callApi('weekly', 'messages', { reportId })
}

/** 追加周报对话消息 */
export function addWeeklyMessage(reportId: number, content: string): Promise<{ readonly messageId: number }> {
    return callApi('weekly', 'message-add', { reportId, content, requestId: `chat-${Date.now()}` })
}

/** 查询 AI 任务状态：供页面轮询长任务 */
export function getAiTask(taskId: number): Promise<AiTaskState> {
    return callApi('ai', 'task-get', { taskId })
}
