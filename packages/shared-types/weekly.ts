/**
 * 跨端周报类型：结构化表单、SMART 目标、AI 分析与对话 DTO，供小程序表单与云函数接口共用。
 * 复用约定：仅声明类型与字面量联合，纯校验规则放 @shared-utils/weekly；字段与服务端白名单输出一致。
 * 关键约束：不暴露数据库行结构；AI 分析字段只含可展示文案；对话 role 限定 user/assistant。
 */

/** SMART 目标五维：具体/可衡量/可达成/相关性/时限 */
export interface SmartGoal {
    readonly specific: string
    readonly measurable: string
    readonly achievable: string
    readonly relevant: string
    readonly timeBound: string
}

/** 周报结构化表单内容 */
export interface WeeklyForm {
    readonly learned: string
    readonly problems: string
    readonly weakPoints: string
    readonly achievements: string
    readonly improvement: string
    readonly smartGoal: SmartGoal
}

/** 周报 AI 分析结果 */
export interface WeeklyAnalysis {
    readonly praise: string
    readonly difficulties: string
    readonly goalSuggestions: string
    readonly evaluation: string
}

/** 周报概要 DTO */
export interface WeeklyReportView {
    readonly id: number
    readonly childId: number
    readonly year: number
    readonly weekNumber: number
    readonly form: WeeklyForm
    readonly analysis: WeeklyAnalysis | null
    readonly createdAt: string
}

/** 周报对话消息角色 */
export type WeeklyMessageRole = 'user' | 'assistant'

/** 周报对话消息 DTO */
export interface WeeklyMessageView {
    readonly id: number
    readonly role: WeeklyMessageRole
    readonly content: string
    readonly createdAt: string
}
