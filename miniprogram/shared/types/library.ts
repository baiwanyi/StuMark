/**
 * 跨端题库类型：题目元数据、索引项与 AI 思路/出卷 DTO，供小程序浏览与云函数接口共用。
 * 复用约定：仅声明类型与字面量联合；题干正文与图片走题库内容源，类型层只表达索引与元信息。
 * 关键约束：不在类型中放批量导出能力；图片访问地址由服务端签发短期 URL，客户端不持有长期链接。
 */

/** 题目难度 */
export type Difficulty = 'easy' | 'medium' | 'hard'

/** 题库题目索引项 */
export interface LibraryItemView {
    readonly id: number
    readonly docId: number
    readonly title: string
    readonly subject: string
    readonly difficulty: Difficulty
    readonly tags: readonly string[]
    readonly hasImages: boolean
}

/** 题库文档概要 */
export interface LibraryDocView {
    readonly id: number
    readonly title: string
    readonly subject: string
    readonly version: number
    readonly itemCount: number
}

/** AI 思路结果 */
export interface LibraryHintView {
    readonly cached: boolean
    readonly hint: string
}

/** AI 出卷结果 */
export interface LibraryPaperView {
    readonly taskId: number
    readonly status: 'queued' | 'running' | 'succeeded' | 'failed'
}
