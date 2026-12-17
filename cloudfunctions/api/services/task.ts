/**
 * task 域服务：作业创建/查询/提交、内容安全预审与 AI 评分入队（预扣点数）。
 * 复用约定：数据读写走 cb_task_* 参数化 RPC，预扣与查询复用 lib/credit、quota 服务；
 * 目标孩子由 lib/scope 解析 actAs 结果，令牌版本二次校验复用 family 服务；
 * 等级到成长积分映射复用 @shared-utils/points，与前端展示同源。
 * 关键约束：同一作业仅评分一次，预扣/入队均以 taskId 为幂等主体；内容安全不通过不扣点不入队；
 * 余额不足抛 QUOTA_EXCEEDED 且不产生任何账本流水；返回 DTO 只含白名单字段。
 */
import { type PermissionKey } from '@shared-types/permissions'
import { assertIdentityCurrent } from './family'
import { normalizePaging } from './point'
import { getBalance } from './quota'
import { applyLedger, buildIdempotencyKey } from '../lib/credit'
import { ApiError } from '../lib/errors'
import { assertPermission } from '../lib/permission'
import { callRpcObject, readBool, readInt, readObjectArray } from '../lib/rpc'
import { type IdentityScope, resolveActiveChildId } from '../lib/scope'
import { assertTextSafe } from '../lib/seccheck'

/** 作业类型白名单 */
const TASK_TYPES: readonly string[] = ['composition', 'mindmap', 'reading_note']

/** 作业概要 DTO */
export interface TaskItemDto {
    readonly id: number
    readonly title: string
    readonly type: string
    readonly subject: string
    readonly status: string
    readonly createdAt: unknown
}

/** 提交概要 DTO */
export interface SubmissionDto {
    readonly id: number
    readonly content: string
    readonly grade: string
    readonly aiScore: number | null
    readonly scoredAt: unknown
    readonly createdAt: unknown
}

/** 作业详情 DTO */
export interface TaskDetailDto {
    readonly found: boolean
    readonly task: TaskItemDto | null
    readonly submission: SubmissionDto | null
}

/** 创建作业入参 */
export interface CreateTaskInput {
    readonly title: string
    readonly type: string
    readonly subject: string
}

/** 校验作业类型 */
export function isValidTaskType(value: unknown): value is 'composition' | 'mindmap' | 'reading_note' {
    return typeof value === 'string' && TASK_TYPES.includes(value)
}

/** 读取作业列表 DTO */
function toTaskItem(item: Record<string, unknown>): TaskItemDto {
    return {
        id: readInt(item['id']) ?? 0,
        title: typeof item['title'] === 'string' ? item['title'] : '',
        type: typeof item['type'] === 'string' ? item['type'] : '',
        subject: typeof item['subject'] === 'string' ? item['subject'] : '',
        status: typeof item['status'] === 'string' ? item['status'] : '',
        createdAt: item['createdAt'] ?? null,
    }
}

/** 从 RPC 结果读取提交 DTO */
function toSubmission(value: unknown): SubmissionDto | null {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
    const item = value as Record<string, unknown>
    const aiScore = item['aiScore']
    return {
        id: readInt(item['id']) ?? 0,
        content: typeof item['content'] === 'string' ? item['content'] : '',
        grade: typeof item['grade'] === 'string' ? item['grade'] : '',
        aiScore: typeof aiScore === 'number' && Number.isSafeInteger(aiScore) ? aiScore : null,
        scoredAt: item['scoredAt'] ?? null,
        createdAt: item['createdAt'] ?? null,
    }
}

/** 创建作业：家长布置，归属当前 actAs 孩子 */
export async function createTask(
    identity: IdentityScope,
    input: CreateTaskInput,
): Promise<{ readonly taskId: number }> {
    await assertIdentityCurrent(identity)
    assertPermission(identity.role, 'task:manage' as PermissionKey)
    if (input.title.trim().length === 0 || input.title.length > 128) {
        throw new ApiError('VALIDATION_FAILED', '作业标题须为 1 到 128 个字符')
    }
    if (!isValidTaskType(input.type)) {
        throw new ApiError('VALIDATION_FAILED', '作业类型无效')
    }
    if (input.subject.length > 32) {
        throw new ApiError('VALIDATION_FAILED', '学科名称过长')
    }
    const childId = resolveActiveChildId(identity)
    const data = await callRpcObject('cb_task_create', {
        p_family_id: identity.familyId,
        p_child_id: childId,
        p_title: input.title.trim(),
        p_type: input.type,
        p_subject: input.subject.trim(),
        p_created_by: identity.memberId,
    })
    return { taskId: readInt(data['taskId']) ?? 0 }
}

/** 作业列表：按家庭+孩子过滤，可按状态筛选 */
export async function listTasks(
    identity: IdentityScope,
    status: unknown,
    limit: unknown,
    offset: unknown,
): Promise<{ readonly total: number; readonly items: readonly TaskItemDto[] }> {
    await assertIdentityCurrent(identity)
    const childId = resolveActiveChildId(identity)
    const paging = normalizePaging(limit, offset)
    const statusFilter = typeof status === 'string' && ['pending', 'submitted', 'graded'].includes(status) ? status : ''
    const data = await callRpcObject('cb_task_list', {
        p_family_id: identity.familyId,
        p_child_id: childId,
        p_limit: paging.limit,
        p_offset: paging.offset,
        p_status: statusFilter,
    })
    return {
        total: readInt(data['total']) ?? 0,
        items: readObjectArray(data['items']).map(toTaskItem),
    }
}

/** 作业详情：含最新提交，越权返回 found=false */
export async function getTask(identity: IdentityScope, taskId: number): Promise<TaskDetailDto> {
    await assertIdentityCurrent(identity)
    if (!Number.isSafeInteger(taskId) || taskId <= 0) {
        throw new ApiError('VALIDATION_FAILED', '作业标识无效')
    }
    const childId = resolveActiveChildId(identity)
    const data = await callRpcObject('cb_task_get', {
        p_family_id: identity.familyId,
        p_child_id: childId,
        p_task_id: taskId,
    })
    if (!readBool(data['found'])) {
        return { found: false, task: null, submission: null }
    }
    const task = data['task']
    return {
        found: true,
        task: typeof task === 'object' && task !== null && !Array.isArray(task)
            ? toTaskItem(task as Record<string, unknown>)
            : null,
        submission: toSubmission(data['submission']),
    }
}

/** 提交作业：内容安全预审后写入，仅 pending 作业可提交 */
export async function submitTask(
    identity: IdentityScope,
    taskId: number,
    content: string,
    requestId: string,
): Promise<{ readonly submissionId: number | null; readonly replayed: boolean; readonly rejected: boolean }> {
    await assertIdentityCurrent(identity)
    if (!Number.isSafeInteger(taskId) || taskId <= 0 || requestId.trim().length === 0) {
        throw new ApiError('VALIDATION_FAILED', '提交参数无效')
    }
    assertTextSafe(content)
    const childId = resolveActiveChildId(identity)
    const idempotencyKey = buildIdempotencyKey(
        identity.familyId, 'task_submit', String(taskId), requestId,
    )
    const data = await callRpcObject('cb_task_submit', {
        p_family_id: identity.familyId,
        p_child_id: childId,
        p_task_id: taskId,
        p_content: content,
        p_idempotency_key: idempotencyKey,
    })
    return {
        submissionId: readInt(data['submissionId']),
        replayed: readBool(data['replayed']),
        rejected: readBool(data['rejected']),
    }
}

/** 请求 AI 评分：内容安全预审 → 读价目 → 余额校验 → 预扣点数 → 入队评分任务 */
export async function requestGrade(
    identity: IdentityScope,
    taskId: number,
    requestId: string,
): Promise<{ readonly taskId: number; readonly replayed: boolean; readonly creditCost: number }> {
    await assertIdentityCurrent(identity)
    if (!Number.isSafeInteger(taskId) || taskId <= 0 || requestId.trim().length === 0) {
        throw new ApiError('VALIDATION_FAILED', '评分请求参数无效')
    }
    const childId = resolveActiveChildId(identity)
    const detail = await getTask(identity, taskId)
    if (!detail.found || detail.task === null) {
        throw new ApiError('NOT_FOUND', '作业不存在')
    }
    if (detail.task.status !== 'submitted' || detail.submission === null) {
        throw new ApiError('VALIDATION_FAILED', '请先提交作业再请求评分')
    }
    assertTextSafe(detail.submission.content)

    const creditCost = await readPrice('ai_score', 5)
    const enqueued = await enqueuePaidAiTask({
        identity,
        childId,
        taskType: 'task_grade',
        actionCode: 'ai_score',
        bizId: String(taskId),
        creditCost,
        payload: {
            taskId,
            submissionId: detail.submission.id,
            childId,
            content: detail.submission.content,
            creditCost,
        },
    })
    return { ...enqueued, creditCost }
}

/** 通用付费 AI 入队：按 actionCode 读价目、校验余额、预扣点数并入队，返回任务标识与幂等标记 */
async function enqueuePaidAiTask(input: {
    readonly identity: IdentityScope
    readonly childId: number
    readonly taskType: string
    readonly actionCode: string
    readonly bizId: string
    readonly creditCost: number
    readonly payload: Record<string, unknown>
}): Promise<{ readonly taskId: number; readonly replayed: boolean }> {
    const balance = await getBalance(input.identity)
    if (balance.balance < input.creditCost) {
        throw new ApiError('QUOTA_EXCEEDED', 'AI 点数不足，请先补充点数')
    }
    await applyLedger({
        familyId: input.identity.familyId,
        direction: 'reserve',
        amount: input.creditCost,
        bizType: input.actionCode,
        bizId: input.bizId,
        idempotencyKey: buildIdempotencyKey(input.identity.familyId, input.actionCode, input.bizId, 'reserve'),
        priceListVersion: 'v1',
        platform: '',
        batchId: null,
    })
    const data = await callRpcObject('cb_ai_task_enqueue', {
        p_family_id: input.identity.familyId,
        p_child_id: input.childId,
        p_task_type: input.taskType,
        p_payload: input.payload,
        p_idempotency_key: buildIdempotencyKey(input.identity.familyId, input.taskType, input.bizId, 'enqueue'),
    })
    return {
        taskId: readInt(data['taskId']) ?? 0,
        replayed: readBool(data['replayed']),
    }
}

/** 读取当前生效的 AI 动作点数，缺失时用价目默认值 */
async function readPrice(actionCode: string, fallback: number): Promise<number> {
    const data = await callRpcObject('cb_credit_price_list', {})
    const items = readObjectArray(data['items'])
    const price = items.find((item): boolean => item['actionCode'] === actionCode)
    const cost = price === undefined ? null : readInt(price['creditCost'])
    return cost !== null && cost > 0 ? cost : fallback
}

/** 追加作业对话消息 */
export async function addTaskMessage(
    identity: IdentityScope,
    taskId: number,
    role: 'user' | 'assistant',
    content: string,
): Promise<{ readonly messageId: number }> {
    await assertIdentityCurrent(identity)
    if (!Number.isSafeInteger(taskId) || taskId <= 0 || content.trim().length === 0) {
        throw new ApiError('VALIDATION_FAILED', '对话内容无效')
    }
    assertTextSafe(content)
    const childId = resolveActiveChildId(identity)
    const data = await callRpcObject('cb_task_message_add', {
        p_family_id: identity.familyId,
        p_child_id: childId,
        p_task_id: taskId,
        p_role: role,
        p_content: content,
    })
    return { messageId: readInt(data['messageId']) ?? 0 }
}

/** 查询作业对话消息 */
export async function listTaskMessages(
    identity: IdentityScope,
    taskId: number,
): Promise<{ readonly items: readonly { readonly id: number; readonly role: string; readonly content: string; readonly createdAt: unknown }[] }> {
    await assertIdentityCurrent(identity)
    if (!Number.isSafeInteger(taskId) || taskId <= 0) {
        throw new ApiError('VALIDATION_FAILED', '作业标识无效')
    }
    const childId = resolveActiveChildId(identity)
    const data = await callRpcObject('cb_task_messages', {
        p_family_id: identity.familyId,
        p_child_id: childId,
        p_task_id: taskId,
        p_limit: 100,
    })
    const items = readObjectArray(data['items']).map((item) => ({
        id: readInt(item['id']) ?? 0,
        role: typeof item['role'] === 'string' ? item['role'] : '',
        content: typeof item['content'] === 'string' ? item['content'] : '',
        createdAt: item['createdAt'] ?? null,
    }))
    return { items }
}

/** 请求 AI 起名：校验作业归属与内容安全，预扣点数入队，结果回写作业标题 */
export async function requestName(
    identity: IdentityScope,
    taskId: number,
    content: string,
    requestId: string,
): Promise<{ readonly taskId: number; readonly replayed: boolean; readonly creditCost: number }> {
    await assertIdentityCurrent(identity)
    if (!Number.isSafeInteger(taskId) || taskId <= 0 || requestId.trim().length === 0) {
        throw new ApiError('VALIDATION_FAILED', '起名请求参数无效')
    }
    assertTextSafe(content)
    const detail = await getTask(identity, taskId)
    if (!detail.found || detail.task === null) {
        throw new ApiError('NOT_FOUND', '作业不存在')
    }
    const creditCost = await readPrice('ai_name', 2)
    const enqueued = await enqueuePaidAiTask({
        identity,
        childId: resolveActiveChildId(identity),
        taskType: 'task_name',
        actionCode: 'ai_name',
        bizId: `${taskId}:${requestId}`,
        creditCost,
        payload: {
            taskId,
            childId: resolveActiveChildId(identity),
            subject: detail.task.subject,
            content,
            creditCost,
        },
    })
    return { ...enqueued, creditCost }
}

/** 请求 AI 出题：按学科/年级/类型生成题目，预扣点数入队，结果存 AI 任务返回供页面展示 */
export async function requestQuestion(
    identity: IdentityScope,
    subject: string,
    grade: string,
    type: string,
    content: string,
    requestId: string,
): Promise<{ readonly taskId: number; readonly replayed: boolean; readonly creditCost: number }> {
    await assertIdentityCurrent(identity)
    if (requestId.trim().length === 0 || subject.length > 32 || grade.length > 32) {
        throw new ApiError('VALIDATION_FAILED', '出题请求参数无效')
    }
    if (!isValidTaskType(type)) {
        throw new ApiError('VALIDATION_FAILED', '作业类型无效')
    }
    if (content.trim().length > 0) {
        assertTextSafe(content)
    }
    const creditCost = await readPrice('ai_question', 3)
    const enqueued = await enqueuePaidAiTask({
        identity,
        childId: resolveActiveChildId(identity),
        taskType: 'task_question',
        actionCode: 'ai_question',
        bizId: requestId,
        creditCost,
        payload: { childId: resolveActiveChildId(identity), subject, grade, type, content, creditCost },
    })
    return { ...enqueued, creditCost }
}

/** 请求 AI 对话回复：先写用户消息，再带最近对话预扣点数入队，回复由 worker 回写 assistant 消息 */
export async function requestChat(
    identity: IdentityScope,
    taskId: number,
    content: string,
    requestId: string,
): Promise<{ readonly taskId: number; readonly replayed: boolean; readonly creditCost: number }> {
    await assertIdentityCurrent(identity)
    if (!Number.isSafeInteger(taskId) || taskId <= 0 || requestId.trim().length === 0) {
        throw new ApiError('VALIDATION_FAILED', '对话请求参数无效')
    }
    assertTextSafe(content)
    const detail = await getTask(identity, taskId)
    if (!detail.found || detail.task === null) {
        throw new ApiError('NOT_FOUND', '作业不存在')
    }
    await addTaskMessage(identity, taskId, 'user', content)
    const messages = await listTaskMessages(identity, taskId)
    const history = messages.items
        .filter((item): boolean => item.role === 'user' || item.role === 'assistant')
        .slice(-8)
        .map((item): string => `${item.role}: ${item.content}`)
    const creditCost = await readPrice('ai_chat', 3)
    const childId = resolveActiveChildId(identity)
    const enqueued = await enqueuePaidAiTask({
        identity,
        childId,
        taskType: 'task_chat',
        actionCode: 'ai_chat',
        bizId: `${taskId}:${requestId}`,
        creditCost,
        payload: {
            taskId,
            childId,
            content,
            history,
            creditCost,
        },
    })
    return { ...enqueued, creditCost }
}
