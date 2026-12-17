/**
 * 作业服务：封装 task 域接口，供作业列表/编辑/详情与 AI 评分轮询页面调用。
 * 复用约定：统一经 services/api 的 callApi，DTO 与 shared/types/task 对齐；AI 评分返回 taskId 供轮询。
 * 关键约束：页面不直接拼 API 路径；写操作携带 requestId 幂等键且目标孩子由后端 actAs 决定；
 * 列表/详情/消息等读查询可传 childId 切换孩子，服务端按可见集合校验。
 */
import { callApi } from './api'
import { type TaskDetail, type TaskItem } from '../shared/types/task'

export type { TaskDetail, TaskItem } from '../shared/types/task'

/** 分页结果通用形状 */
interface PagedResult<T> {
    readonly total: number
    readonly items: readonly T[]
}

/** AI 评分入队结果 */
export interface GradeResult {
    readonly taskId: number
    readonly replayed: boolean
    readonly creditCost: number
}

/** 作业列表：childId 由家长切换孩子时传入 */
export function listTasks(
    status = '',
    limit = 20,
    offset = 0,
    childId?: number,
): Promise<PagedResult<TaskItem>> {
    return callApi<PagedResult<TaskItem>>('task', 'list', childId === undefined ? { status, limit, offset } : { status, limit, offset, childId })
}

/** 作业详情：childId 由家长切换孩子查看时传入 */
export function getTask(taskId: number, childId?: number): Promise<TaskDetail> {
    return callApi<TaskDetail>('task', 'get', childId === undefined ? { taskId } : { taskId, childId })
}

/** 作业对话消息列表：childId 由家长切换孩子查看时传入 */
export function listTaskMessages(
    taskId: number,
    childId?: number,
): Promise<{ readonly items: readonly { readonly id: number; readonly role: string; readonly content: string; readonly createdAt: unknown }[] }> {
    return callApi('task', 'messages', childId === undefined ? { taskId } : { taskId, childId })
}

/** 创建作业 */
export function createTask(
    title: string,
    type: string,
    subject: string,
): Promise<{ readonly taskId: number }> {
    return callApi('task', 'create', { title, type, subject })
}

/** 提交作业 */
export function submitTask(
    taskId: number,
    content: string,
    requestId: string,
): Promise<{ readonly submissionId: number | null; readonly replayed: boolean; readonly rejected: boolean }> {
    return callApi('task', 'submit', { taskId, content, requestId })
}

/** 请求 AI 评分 */
export function requestGrade(taskId: number, requestId: string): Promise<GradeResult> {
    return callApi<GradeResult>('task', 'grade', { taskId, requestId })
}

/** 追加作业对话消息 */
export function addTaskMessage(
    taskId: number,
    role: 'user' | 'assistant',
    content: string,
): Promise<{ readonly messageId: number }> {
    return callApi('task', 'message-add', { taskId, role, content })
}

/** 请求 AI 起名：入队后回写作业标题 */
export function requestName(
    taskId: number,
    content: string,
    requestId: string,
): Promise<GradeResult> {
    return callApi<GradeResult>('task', 'name', { taskId, content, requestId })
}

/** 请求 AI 出题：生成题目供页面展示 */
export function requestQuestion(
    subject: string,
    grade: string,
    type: string,
    content: string,
    requestId: string,
): Promise<GradeResult> {
    return callApi<GradeResult>('task', 'question', { subject, grade, type, content, requestId })
}

/** 请求 AI 对话回复：入队后由 worker 回写 assistant 消息 */
export function requestChat(
    taskId: number,
    content: string,
    requestId: string,
): Promise<GradeResult> {
    return callApi<GradeResult>('task', 'chat', { taskId, content, requestId })
}
