/**
 * 跨端学习中心类型：课程、预习、费曼心得、课堂问答与 20 题测验 DTO，供小程序与云函数接口共用。
 * 复用约定：仅声明类型与字面量联合；内容规则与门控由服务端裁决，前端类型只表达形状。
 * 关键约束：不作为数据库行结构暴露；测验截止时间 deadlineAt 为服务端唯一时间源（Unix 毫秒）。
 */

/** 学科 */
export type Subject = 'chinese' | 'math' | 'english' | 'science' | 'other'

/** 课程概要 */
export interface LessonView {
    readonly id: number
    readonly childId: number
    readonly subject: Subject
    readonly topic: string
    readonly previewScore: number | null
    readonly noteScore: number | null
    readonly quizScore: number | null
    readonly createdAt: string
}

/** 预习导学内容 */
export interface PreviewForm {
    readonly content: string
    readonly existingKnowledge: string
    readonly questions: string
}

/** 预习 AI 分析结果 */
export interface PreviewAnalysis {
    readonly completeness: number
    readonly highlights: string
    readonly suggestions: string
}

/** 费曼四问学习心得 */
export interface NoteForm {
    readonly summary: string
    readonly example: string
    readonly stuckPoint: string
    readonly memoryHook: string
}

/** 心得 AI 评估结果 */
export interface NoteEvaluation {
    readonly completeness: number
    readonly missing: string
    readonly corrections: string
    readonly suggestions: string
}

/** 一道课堂问答 */
export interface PreviewQuizItem {
    readonly id: number
    readonly question: string
    readonly referenceAnswer: string
    readonly analysis: string
}

/** 测验题型 */
export type QuizQuestionType = 'single' | 'multiple' | 'short'

/** 一道测验题（面向客户端，答案字段仅客观题在批改后返回） */
export interface QuizQuestion {
    readonly id: string
    readonly type: QuizQuestionType
    readonly stem: string
    readonly options: readonly string[]
    readonly score: number
}

/** 测验记录状态 */
export type QuizStatus = 'pending' | 'submitted' | 'graded'

/** 测验概要与时间信息 */
export interface QuizView {
    readonly id: number
    readonly childId: number
    readonly lessonId: number
    readonly noteId: number
    readonly status: QuizStatus
    readonly questions: readonly QuizQuestion[]
    readonly results: readonly QuizResultItem[] | null
    readonly deadlineAt: number
    readonly submittedAt: number | null
    readonly score: number | null
    readonly createdAt: string
}

/** 单题批改结果 */
export interface QuizResultItem {
    readonly questionId: string
    readonly correct: boolean
    readonly earned: number
    readonly comment: string
}

/** 单题作答 */
export interface QuizAnswer {
    readonly questionId: string
    readonly answer: string | readonly string[]
}
