/**
 * aiTaskWorker 任务：每分钟领取一个排队中的 AI 长任务，调用 AI 生成结构化结果并回写业务表。
 * 复用约定：领取/成功/失败经 cb_ai_task_* RPC（行锁 SKIP LOCKED + 租约），AI 调用走 lib/ai 的 cloudbaseone/ai；
 * 业务回写按 taskType 调对应 RPC（周报分析与对话、心得评估、测验出题与批改、题库思路缓存写回）；失败由 fail RPC 计数重试≤2次并退点。
 * 关键约束：单轮只领取一个任务，失败隔离不影响调度器其他任务；payload 缺 content 时按无内容处理；
 * 重复领取靠租约与状态机防重；任务产出只写白名单字段，不回显 AI 原始响应。
 */
import { pointsForGrade } from '@shared-utils/points'
import { type ScheduledTask } from 'cloudbaseone/runtime/core'
import { generateTaskResult, type AiTaskType } from '../lib/ai'
import { callRpcObject } from '../lib/db'

/** 领取租约时长：略大于 AI 最大超时 120 秒 */
const LEASE_MS = 150_000
/** 合法的 AI 任务类型 */
const TASK_TYPES: readonly string[] = [
    'task_grade', 'task_name', 'task_question', 'task_chat', 'weekly_analyze', 'weekly_chat',
    'quiz_generate', 'quiz_grade', 'preview_analyze', 'note_evaluate', 'library_hint', 'library_paper',
]

/** 领取到的任务 */
interface ClaimedTask {
    readonly id: number
    readonly familyId: number
    readonly taskType: AiTaskType
    readonly payload: Record<string, unknown>
}

/** 读取领取结果：claimed=false 返回 null */
function readClaim(data: Record<string, unknown>): ClaimedTask | null {
    if (data['claimed'] !== true) return null
    const id = data['id']
    const familyId = data['familyId']
    const taskType = data['taskType']
    if (typeof id !== 'number' || typeof familyId !== 'number'
        || typeof taskType !== 'string' || !TASK_TYPES.includes(taskType)) {
        return null
    }
    const payload = data['payload']
    return {
        id,
        familyId,
        taskType: taskType as AiTaskType,
        payload: typeof payload === 'object' && payload !== null && !Array.isArray(payload)
            ? payload as Record<string, unknown>
            : {},
    }
}

/** AI 产出回写业务表：按任务类型调对应 RPC */
async function persistResult(task: ClaimedTask, result: Record<string, unknown>): Promise<Record<string, unknown>> {
    switch (task.taskType) {
        case 'task_grade': {
            const taskId = task.payload['taskId']
            const submissionId = task.payload['submissionId']
            const content = typeof task.payload['content'] === 'string' ? task.payload['content'] : ''
            const grade = typeof result['grade'] === 'string' ? result['grade'] : ''
            const score = typeof result['score'] === 'number' && Number.isSafeInteger(result['score']) ? result['score'] : 0
            const comment = typeof result['comment'] === 'string' ? result['comment'] : ''
            const pointChange = pointsForGrade(grade) ?? 0
            if (typeof taskId === 'number' && typeof submissionId === 'number') {
                const graded = await callRpcObject('cb_task_set_grade', {
                    p_family_id: task.familyId,
                    p_task_id: taskId,
                    p_submission_id: submissionId,
                    p_grade: grade,
                    p_ai_score: score,
                    p_content: comment || content,
                    p_point_amount: pointChange,
                    p_point_idempotency_key: `task-grade-point:${taskId}:${submissionId}`,
                })
                if (readBoolField(graded, 'ok')) {
                    await settleCredit(task, typeof task.payload['creditCost'] === 'number' ? task.payload['creditCost'] : 0)
                    return { ...result, graded: true }
                }
            }
            return { ...result, graded: false }
        }
        case 'task_name': {
            const taskId = task.payload['taskId']
            const title = typeof result['title'] === 'string' ? result['title'].trim().slice(0, 128) : ''
            if (typeof taskId === 'number' && title.length > 0) {
                const named = await callRpcObject('cb_task_set_title', {
                    p_family_id: task.familyId,
                    p_child_id: task.payload['childId'] ?? 0,
                    p_task_id: taskId,
                    p_title: title,
                })
                if (readBoolField(named, 'ok')) {
                    await settleCredit(task, typeof task.payload['creditCost'] === 'number' ? task.payload['creditCost'] : 0)
                    return { ...result, named: true }
                }
            }
            return { ...result, named: false }
        }
        case 'task_chat': {
            const taskId = task.payload['taskId']
            const reply = typeof result['reply'] === 'string' ? result['reply'].trim() : ''
            if (typeof taskId === 'number' && reply.length > 0) {
                const replied = await callRpcObject('cb_task_chat_reply', {
                    p_family_id: task.familyId,
                    p_child_id: task.payload['childId'] ?? 0,
                    p_task_id: taskId,
                    p_source_ai_task_id: task.id,
                    p_content: reply,
                })
                if (typeof replied['messageId'] === 'number') {
                    await settleCredit(task, typeof task.payload['creditCost'] === 'number' ? task.payload['creditCost'] : 0)
                    return { reply, replied: true }
                }
            }
            return { ...result, replied: false }
        }
        case 'task_question':
            await settleCredit(task, typeof task.payload['creditCost'] === 'number' ? task.payload['creditCost'] : 0)
            return result
        case 'weekly_analyze': {
            const reportId = task.payload['reportId']
            if (typeof reportId === 'number') {
                const analysis = {
                    praise: typeof result['praise'] === 'string' ? result['praise'] : '',
                    difficulties: typeof result['difficulties'] === 'string' ? result['difficulties'] : '',
                    goalSuggestions: typeof result['goalSuggestions'] === 'string' ? result['goalSuggestions'] : '',
                    evaluation: typeof result['evaluation'] === 'string' ? result['evaluation'] : '',
                }
                const updated = await callRpcObject('cb_weekly_set_analysis', {
                    p_family_id: task.familyId,
                    p_report_id: reportId,
                    p_analysis: analysis,
                })
                if (!readBoolField(updated, 'ok')) {
                    throw new Error('AI 分析结果回写失败')
                }
                await settleCredit(task, typeof task.payload['creditCost'] === 'number' ? task.payload['creditCost'] : 0)
                return { ...result, analyzed: true }
            }
            throw new Error('AI 分析结果缺少周报标识')
        }
        case 'weekly_chat': {
            const reportId = task.payload['reportId']
            const reply = typeof result['reply'] === 'string' ? result['reply'].trim() : ''
            if (typeof reportId === 'number' && reply.length > 0) {
                const replied = await callRpcObject('cb_weekly_message_add', {
                    p_family_id: task.familyId,
                    p_child_id: task.payload['childId'] ?? 0,
                    p_report_id: reportId,
                    p_role: 'assistant',
                    p_content: reply,
                })
                if (typeof replied['messageId'] !== 'number') {
                    throw new Error('AI 对话回复回写失败')
                }
                await settleCredit(task, typeof task.payload['creditCost'] === 'number' ? task.payload['creditCost'] : 0)
                return { reply, replied: true }
            }
            throw new Error('AI 对话回复缺少周报标识')
        }
        case 'preview_analyze': {
            const lessonId = task.payload['lessonId']
            if (typeof lessonId === 'number') {
                await callRpcObject('cb_preview_upsert', {
                    p_family_id: task.familyId,
                    p_child_id: task.payload['childId'] ?? 0,
                    p_lesson_id: lessonId,
                    p_content: {},
                    p_analysis: result,
                    p_completeness: typeof result['completeness'] === 'number' ? result['completeness'] : 0,
                })
                await settleCredit(task, taskCreditCost(task))
            }
            return result
        }
        case 'note_evaluate': {
            const noteId = task.payload['noteId']
            if (typeof noteId === 'number') {
                await callRpcObject('cb_note_set_evaluation', {
                    p_family_id: task.familyId,
                    p_note_id: noteId,
                    p_evaluation: result,
                    p_completeness: typeof result['completeness'] === 'number' ? result['completeness'] : 0,
                })
                await settleCredit(task, taskCreditCost(task))
            }
            return result
        }
        case 'quiz_generate': {
            const lessonId = task.payload['lessonId']
            const noteId = task.payload['noteId']
            if (typeof lessonId === 'number' && typeof noteId === 'number') {
                const questions = Array.isArray(result['questions']) ? result['questions'] : []
                const deadline = Date.now() + 45 * 60 * 1000
                const created = await callRpcObject('cb_quiz_create', {
                    p_family_id: task.familyId,
                    p_child_id: task.payload['childId'] ?? 0,
                    p_lesson_id: lessonId,
                    p_note_id: noteId,
                    p_questions: questions,
                    p_deadline_at: deadline,
                })
                const quizId = created['quizId']
                if (typeof quizId === 'number') {
                    await settleCredit(task, taskCreditCost(task))
                    return { ...result, quizId }
                }
            }
            return result
        }
        case 'quiz_grade': {
            const quizId = task.payload['quizId']
            if (typeof quizId === 'number') {
                const results = Array.isArray(result['results']) ? result['results'] : []
                const rawScore = result['score']
                const score = typeof rawScore === 'number' && Number.isSafeInteger(rawScore) && rawScore >= 0
                    ? rawScore
                    : 0
                await callRpcObject('cb_quiz_set_result', {
                    p_family_id: task.familyId,
                    p_quiz_id: quizId,
                    p_results: results,
                    p_score: score,
                })
                await settleCredit(task, taskCreditCost(task))
            }
            return result
        }
        case 'library_hint': {
            const itemId = task.payload['itemId']
            if (typeof itemId === 'number') {
                await callRpcObject('cb_library_set_answer_hint', {
                    p_family_id: task.familyId,
                    p_item_id: itemId,
                    p_hint: result,
                })
            }
            await settleCredit(task, taskCreditCost(task))
            return result
        }
        case 'library_paper':
            await settleCredit(task, taskCreditCost(task))
            return result
    }
}

/** AI 长任务 worker：最小间隔 1 分钟，每轮领取并处理一个任务 */
export const aiTaskWorker: ScheduledTask = {
    name: 'aiTaskWorker',
    intervalMs: 60_000,
    run: async (): Promise<void> => {
        const claimData = await callRpcObject('cb_ai_task_claim', {
            p_lease_until: new Date(Date.now() + LEASE_MS).toISOString(),
        })
        const task = readClaim(claimData)
        if (task === null) return
        try {
            const result = await generateTaskResult<Record<string, unknown>>(task.taskType, task.payload)
            const finalResult = await persistResult(task, result)
            await callRpcObject('cb_ai_task_succeed', { p_task_id: task.id, p_result: finalResult })
        } catch (error) {
            const message = error instanceof Error ? error.message : 'AI 任务处理失败'
            const failData = await callRpcObject('cb_ai_task_fail', { p_task_id: task.id, p_error: message })
            await refundIfNeeded(task, failData)
        }
    },
}

/** 从 RPC 结果读取布尔字段 */
function readBoolField(data: Record<string, unknown>, key: string): boolean {
    return data[key] === true
}

/** 读取 payload 中入队时写入的预扣点数 */
function taskCreditCost(task: ClaimedTask): number {
    const cost = task.payload['creditCost']
    return typeof cost === 'number' && Number.isSafeInteger(cost) && cost > 0 ? cost : 0
}

/** 读取 payload 中的预扣流水 ID：批次占用释放/回补的定位键 */
function readReserveLedgerId(payload: Record<string, unknown>): number | null {
    const value = payload['_reserveLedgerId']
    return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null
}

/** 结算预扣点数：从冻结额扣减（balance 不动，frozen-cost），并释放对应批次占用 */
async function settleCredit(task: ClaimedTask, cost: number): Promise<void> {
    if (cost <= 0) return
    await callRpcObject('cb_credit_apply', {
        p_family_id: task.familyId,
        p_balance_delta: 0,
        p_frozen_delta: -cost,
        p_idempotency_key: `settle:${task.taskType}:${task.id}`,
        p_direction: 'debit',
        p_biz_type: 'ai_task_settle',
        p_biz_id: String(task.id),
        p_amount: cost,
        p_price_list_version: '',
        p_platform: '',
        p_batch_id: null,
        p_reserve_ledger_id: readReserveLedgerId(task.payload),
    })
}

/** 终态失败时按 payload.creditCost 退点：冻结额返还可用余额并回补批次占用 */
async function refundIfNeeded(task: ClaimedTask, failData: Record<string, unknown>): Promise<void> {
    if (failData['status'] !== 'failed') return
    const cost = task.payload['creditCost']
    if (typeof cost !== 'number' || cost <= 0) return
    await callRpcObject('cb_credit_apply', {
        p_family_id: task.familyId,
        p_balance_delta: cost,
        p_frozen_delta: -cost,
        p_idempotency_key: `refund:${task.taskType}:${task.id}`,
        p_direction: 'refund',
        p_biz_type: 'ai_task_refund',
        p_biz_id: String(task.id),
        p_amount: cost,
        p_price_list_version: '',
        p_platform: '',
        p_batch_id: null,
        p_reserve_ledger_id: readReserveLedgerId(task.payload),
    })
}
