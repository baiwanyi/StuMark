/**
 * 跨端实体契约：小程序与云函数共用的核心 DTO 类型，不含服务端内部字段。
 * 复用约定：仅声明类型与联合字面量，不包含运行时代码；业务字段以云函数 DTO 白名单输出为准。
 * 关键约束：不要把数据库行结构直接暴露到前端；新增字段须同步接口与服务端白名单。
 */
import { type FamilyRole } from './permissions'

/** 孩子状态 */
export type ChildStatus = 'active' | 'archived'

/** 作业状态 */
export type TaskStatus = 'pending' | 'submitted' | 'graded'

/** 家庭概要 */
export interface FamilySummary {
    readonly id: string
    readonly name: string
    readonly createdAt: string
}

/** 家庭成员概要 */
export interface MemberSummary {
    readonly id: string
    readonly familyId: string
    readonly nickname: string
    readonly role: FamilyRole
}

/** 孩子概要 */
export interface ChildSummary {
    readonly id: string
    readonly familyId: string
    readonly name: string
    readonly grade: string | null
    readonly status: ChildStatus
}

/** 作业概要 */
export interface TaskSummary {
    readonly id: string
    readonly childId: string
    readonly title: string
    readonly status: TaskStatus
    readonly createdAt: string
}
