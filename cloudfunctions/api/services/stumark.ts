/**
 * stumark 域服务：学习中心课程、预习、费曼心得、测验的 CRUD 与 AI 任务入队。
 * 复用约定：类型与 @shared-types/stumark 对齐；预习/心得完整度门控与测验限时由服务端裁决；
 * AI 出题/批改/评估/预习分析经 paid-ai-task 预扣入队由 worker 结算；令牌版本校验复用 family 服务。
 * 关键约束：测验 deadline_at 为唯一时间源（服务端计算）；心得评估≥80 才解锁测验；提交后按 quizId 幂等入队批改；
 * 写操作目标孩子由 actAs 解析，课程列表读查询经 resolveVisibleChildId 校验可切换孩子且越界按 NOT_FOUND；
 * 返回 DTO 白名单收窄，不暴露数据库行。
 */

import { assertIdentityCurrent } from './family'
import { enqueuePaidAiTask, readPrice } from './paid-ai-task'
import { getBalance } from './quota'
import { ApiError } from '../lib/errors'
import { callRpcObject, readBool, readInt, readObjectArray } from '../lib/rpc'
import { type IdentityScope, resolveActiveChildId, resolveVisibleChildId } from '../lib/scope'

/** 测验限时：45 分钟 */
const QUIZ_DURATION_MS = 45 * 60 * 1000
/** 解锁测验所需心得完整度 */
const QUIZ_UNLOCK_SCORE = 80
/** 合法的学科 */
const VALID_SUBJECTS = ['chinese', 'math', 'english', 'science', 'other'] as const

/** 课程概要 DTO */
export interface LessonDto {
    readonly id: number
    readonly subject: string
    readonly topic: string
    readonly previewScore: number | null
    readonly noteScore: number | null
    readonly quizScore: number | null
}

/** 创建课程入参 */
export interface UpsertLessonInput {
    readonly subject: string
    readonly topic: string
}

/** 保存预习入参 */
export interface SavePreviewInput {
    readonly lessonId: number
    readonly content: unknown
    readonly analysis: unknown
    readonly completeness: number
}

/** 保存心得入参 */
export interface SaveNoteInput {
    readonly lessonId: number
    readonly subject: string
    readonly topic: string
    readonly content: unknown
    readonly evaluation: unknown
    readonly completeness: number
}

/** 判断学科合法 */
function isValidSubject(value: string): boolean {
    return (VALID_SUBJECTS as readonly string[]).includes(value)
}

/** 创建或更新课程 */
export async function upsertLesson(
    identity: IdentityScope,
    input: UpsertLessonInput,
): Promise<{ readonly lessonId: number }> {
    await assertIdentityCurrent(identity)
    if (!isValidSubject(input.subject) || input.topic.trim().length === 0 || input.topic.length > 128) {
        throw new ApiError('VALIDATION_FAILED', '学科或主题无效')
    }
    const childId = resolveActiveChildId(identity)
    const data = await callRpcObject('cb_lesson_upsert', {
        p_family_id: identity.familyId,
        p_child_id: childId,
        p_member_id: identity.memberId,
        p_subject: input.subject,
        p_topic: input.topic,
    })
    return { lessonId: readInt(data['lessonId']) ?? 0 }
}

/** 课程列表 */
export async function listLessons(
    identity: IdentityScope,
    limit: number,
    offset: number,
    childIdInput?: unknown,
): Promise<{ readonly total: number; readonly items: readonly LessonDto[] }> {
    await assertIdentityCurrent(identity)
    const childId = resolveVisibleChildId(identity, childIdInput)
    const data = await callRpcObject('cb_lesson_list', {
        p_family_id: identity.familyId,
        p_child_id: childId,
        p_limit: limit,
        p_offset: offset,
    })
    const items = readObjectArray(data['items']).map((item): LessonDto => ({
        id: readInt(item['id']) ?? 0,
        subject: typeof item['subject'] === 'string' ? item['subject'] : '',
        topic: typeof item['topic'] === 'string' ? item['topic'] : '',
        previewScore: typeof item['previewScore'] === 'number' ? item['previewScore'] : null,
        noteScore: typeof item['noteScore'] === 'number' ? item['noteScore'] : null,
        quizScore: typeof item['quizScore'] === 'number' ? item['quizScore'] : null,
    }))
    return { total: readInt(data['total']) ?? items.length, items }
}

/** 保存预习：完整度 0-100 */
export async function savePreview(
    identity: IdentityScope,
    input: SavePreviewInput,
): Promise<{ readonly previewId: number }> {
    await assertIdentityCurrent(identity)
    validateLessonId(input.lessonId)
    validateCompleteness(input.completeness)
    const childId = resolveActiveChildId(identity)
    const data = await callRpcObject('cb_preview_upsert', {
        p_family_id: identity.familyId,
        p_child_id: childId,
        p_lesson_id: input.lessonId,
        p_content: input.content ?? {},
        p_analysis: input.analysis ?? null,
        p_completeness: input.completeness,
    })
    return { previewId: readInt(data['previewId']) ?? 0 }
}

/** 查询预习详情 */
export async function getPreview(
    identity: IdentityScope,
    lessonId: number,
): Promise<{ readonly found: boolean; readonly content: unknown; readonly analysis: unknown; readonly completeness: number }> {
    await assertIdentityCurrent(identity)
    validateLessonId(lessonId)
    const data = await callRpcObject('cb_preview_get', {
        p_family_id: identity.familyId,
        p_lesson_id: lessonId,
    })
    if (!readBool(data['found'])) {
        return { found: false, content: null, analysis: null, completeness: 0 }
    }
    return {
        found: true,
        content: data['content'] ?? null,
        analysis: data['analysis'] ?? null,
        completeness: readInt(data['completeness']) ?? 0,
    }
}

/** 保存学习心得：完整度由 AI 评估回写，服务端校验范围 */
export async function saveNote(
    identity: IdentityScope,
    input: SaveNoteInput,
): Promise<{ readonly noteId: number }> {
    await assertIdentityCurrent(identity)
    validateLessonId(input.lessonId)
    validateCompleteness(input.completeness)
    if (!isValidSubject(input.subject) || input.topic.trim().length === 0) {
        throw new ApiError('VALIDATION_FAILED', '学科或主题无效')
    }
    const childId = resolveActiveChildId(identity)
    const data = await callRpcObject('cb_note_upsert', {
        p_family_id: identity.familyId,
        p_child_id: childId,
        p_lesson_id: input.lessonId,
        p_subject: input.subject,
        p_topic: input.topic,
        p_content: input.content ?? {},
        p_evaluation: input.evaluation ?? null,
        p_completeness: input.completeness,
    })
    return { noteId: readInt(data['noteId']) ?? 0 }
}

/** 查询心得详情 */
export async function getNote(
    identity: IdentityScope,
    noteId: number,
): Promise<{ readonly found: boolean; readonly lessonId: number; readonly content: unknown; readonly evaluation: unknown; readonly completeness: number }> {
    await assertIdentityCurrent(identity)
    if (!Number.isSafeInteger(noteId) || noteId <= 0) {
        throw new ApiError('VALIDATION_FAILED', '心得标识无效')
    }
    const data = await callRpcObject('cb_note_get', { p_family_id: identity.familyId, p_note_id: noteId })
    if (!readBool(data['found'])) {
        return { found: false, lessonId: 0, content: null, evaluation: null, completeness: 0 }
    }
    return {
        found: true,
        lessonId: readInt(data['lessonId']) ?? 0,
        content: data['content'] ?? null,
        evaluation: data['evaluation'] ?? null,
        completeness: readInt(data['completeness']) ?? 0,
    }
}

/** 请求预习 AI 分析：入队 preview_analyze 长任务 */
export async function requestPreviewAnalysis(
    identity: IdentityScope,
    lessonId: number,
    requestId: string,
): Promise<{ readonly taskId: number; readonly replayed: boolean; readonly creditCost: number }> {
    await assertIdentityCurrent(identity)
    validateLessonId(lessonId)
    const childId = resolveActiveChildId(identity)
    const creditCost = await readPrice('preview_analyze', 10)
    const enqueued = await enqueuePaidAiTask({
        identity,
        childId,
        taskType: 'preview_analyze',
        actionCode: 'preview_analyze',
        bizId: `${lessonId}:${requestId}`,
        creditCost,
        payload: { lessonId, childId, creditCost },
    })
    return { ...enqueued, creditCost }
}

/** 请求心得 AI 评估：入队 note_evaluate 长任务 */
export async function requestNoteEvaluation(
    identity: IdentityScope,
    noteId: number,
    requestId: string,
): Promise<{ readonly taskId: number; readonly replayed: boolean; readonly creditCost: number }> {
    await assertIdentityCurrent(identity)
    if (!Number.isSafeInteger(noteId) || noteId <= 0) {
        throw new ApiError('VALIDATION_FAILED', '心得标识无效')
    }
    const childId = resolveActiveChildId(identity)
    const creditCost = await readPrice('note_evaluate', 6)
    const enqueued = await enqueuePaidAiTask({
        identity,
        childId,
        taskType: 'note_evaluate',
        actionCode: 'note_evaluate',
        bizId: `${noteId}:${requestId}`,
        creditCost,
        payload: { noteId, childId, creditCost },
    })
    return { ...enqueued, creditCost }
}

/** 请求测验：校验心得完整度门槛后入队出题任务 */
export async function requestQuiz(
    identity: IdentityScope,
    input: { readonly lessonId: number; readonly noteId: number; readonly requestId: string },
): Promise<{ readonly taskId: number; readonly replayed: boolean; readonly creditCost: number }> {
    await assertIdentityCurrent(identity)
    validateLessonId(input.lessonId)
    const note = await getNote(identity, input.noteId)
    if (!note.found || note.completeness < QUIZ_UNLOCK_SCORE) {
        throw new ApiError('FORBIDDEN', '学习心得评估达到 80 分后才能开始测验')
    }
    const childId = resolveActiveChildId(identity)
    const creditCost = await readPrice('note_quiz', 10)
    const enqueued = await enqueuePaidAiTask({
        identity,
        childId,
        taskType: 'quiz_generate',
        actionCode: 'note_quiz',
        bizId: `${input.noteId}:${input.requestId}`,
        creditCost,
        payload: { lessonId: input.lessonId, noteId: input.noteId, childId, creditCost },
    })
    return { ...enqueued, creditCost }
}

/** 提交测验：服务端以当前时间判定是否超时，接受后入队 AI 批改 */
export async function submitQuiz(
    identity: IdentityScope,
    quizId: number,
    answers: unknown,
): Promise<{ readonly accepted: boolean; readonly timedOut: boolean; readonly taskId: number; readonly creditCost: number }> {
    await assertIdentityCurrent(identity)
    if (!Number.isSafeInteger(quizId) || quizId <= 0 || !Array.isArray(answers)) {
        throw new ApiError('VALIDATION_FAILED', '测验提交内容无效')
    }
    const creditCost = await readPrice('quiz_grade', 50)
    const balance = await getBalance(identity)
    if (balance.balance < creditCost) {
        throw new ApiError('QUOTA_EXCEEDED', 'AI 点数不足，请先补充点数')
    }
    const data = await callRpcObject('cb_quiz_submit', {
        p_family_id: identity.familyId,
        p_quiz_id: quizId,
        p_answers: answers,
        p_now: Date.now(),
    })
    const isAccepted = readBool(data['accepted'])
    const isTimedOut = readBool(data['timedOut'])
    if (!isAccepted) return { accepted: isAccepted, timedOut: isTimedOut, taskId: 0, creditCost }
    const quiz = await getQuiz(identity, quizId)
    const note = quiz.found && typeof quiz.noteId === 'number'
        ? await getNote(identity, quiz.noteId)
        : null
    const reference = note?.found && typeof note.content === 'object' && note.content !== null
        ? JSON.stringify(note.content)
        : ''
    const childId = resolveActiveChildId(identity)
    const enqueued = await enqueuePaidAiTask({
        identity,
        childId,
        taskType: 'quiz_grade',
        actionCode: 'quiz_grade',
        bizId: String(quizId),
        creditCost,
        payload: { quizId, questions: quiz.questions ?? [], answers, content: reference, creditCost },
    })
    return { accepted: isAccepted, timedOut: isTimedOut, taskId: enqueued.taskId, creditCost }
}

/** 查询测验详情 */
export async function getQuiz(
    identity: IdentityScope,
    quizId: number,
): Promise<{ readonly found: boolean; readonly status: string; readonly noteId: number; readonly questions: unknown; readonly results: unknown; readonly score: number | null; readonly deadlineAt: number }> {
    await assertIdentityCurrent(identity)
    if (!Number.isSafeInteger(quizId) || quizId <= 0) {
        throw new ApiError('VALIDATION_FAILED', '测验标识无效')
    }
    const data = await callRpcObject('cb_quiz_get', { p_family_id: identity.familyId, p_quiz_id: quizId })
    if (!readBool(data['found'])) {
        return { found: false, status: '', noteId: 0, questions: null, results: null, score: null, deadlineAt: 0 }
    }
    return {
        found: true,
        status: typeof data['status'] === 'string' ? data['status'] : '',
        noteId: readInt(data['noteId']) ?? 0,
        questions: data['questions'] ?? null,
        results: data['results'] ?? null,
        score: typeof data['score'] === 'number' ? data['score'] : null,
        deadlineAt: readInt(data['deadlineAt']) ?? 0,
    }
}

/** 生成测验截止时间戳（供 worker 落库时调用，导出以保持时间源单一） */
export function quizDeadlineFrom(nowMs: number): number {
    return nowMs + QUIZ_DURATION_MS
}

function validateLessonId(lessonId: number): void {
    if (!Number.isSafeInteger(lessonId) || lessonId <= 0) {
        throw new ApiError('VALIDATION_FAILED', '课程标识无效')
    }
}

function validateCompleteness(value: number): void {
    if (!Number.isSafeInteger(value) || value < 0 || value > 100) {
        throw new ApiError('VALIDATION_FAILED', '完整度须在 0 到 100 之间')
    }
}
