/**
 * 作业跨端 DTO：小程序作业列表/详情与云函数 task 域返回白名单字段的共享契约。
 * 复用约定：仅声明类型与字面量联合，运行时数据以云函数 DTO 收窄结果为准。
 * 关键约束：不暴露数据库内部字段；新增字段须同步服务端 services/task 的白名单输出。
 */

/** 作业类型 */
export type TaskType = 'composition' | 'mindmap' | 'reading_note'

/** 作业状态 */
export type TaskStatus = 'pending' | 'submitted' | 'graded'

/** 作业概要 */
export interface TaskItem {
    readonly id: number
    readonly title: string
    readonly type: string
    readonly subject: string
    readonly status: TaskStatus | string
    readonly createdAt: unknown
}

/** 最新提交概要 */
export interface SubmissionView {
    readonly id: number
    readonly content: string
    readonly grade: string
    readonly aiScore: number | null
    readonly scoredAt: unknown
    readonly createdAt: unknown
}

/** 作业详情 */
export interface TaskDetail {
    readonly found: boolean
    readonly task: TaskItem | null
    readonly submission: SubmissionView | null
}
