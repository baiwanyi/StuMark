/**
 * weekly 域服务：周报 CRUD、对话消息与 AI 分析任务入队，数据走参数化 RPC 并按家庭+孩子隔离。
 * 复用约定：周报表单形状与 @shared-types/weekly 对齐，SMART 完整度复用 @shared-utils/weekly 纯函数；
 * 令牌版本二次校验复用 family 服务；AI 分析与对话统一入队由 jobs worker 生成并回写。
 * 关键约束：写操作目标孩子由 actAs 解析，周报列表读查询经 resolveVisibleChildId 校验可切换孩子且越界按 NOT_FOUND；
 * AI 产出不在此生成，只落 worker 回写的分析；
 * 返回 DTO 只含白名单字段，不暴露数据库行。
 */
import { type WeeklyForm } from '@shared-types/weekly'
import { isWeeklyFormFilled, smartGoalScore } from '@shared-utils/weekly'
import { assertIdentityCurrent } from './family'
import { enqueuePaidAiTask, readPrice } from './paid-ai-task'
import { getBalance } from './quota'
import { ApiError } from '../lib/errors'
import { callRpcObject, readBool, readInt, readObjectArray } from '../lib/rpc'
import { type IdentityScope, resolveActiveChildId, resolveVisibleChildId } from '../lib/scope'

/** 周报 upsert 入参 */
export interface UpsertWeeklyInput {
    readonly year: number
    readonly weekNumber: number
    readonly form: WeeklyForm
    readonly requestId: string
}

/** 周报概要 DTO */
export interface WeeklySummaryDto {
    readonly id: number
    readonly year: number
    readonly weekNumber: number
    readonly hasAnalysis: boolean
    readonly createdAt: unknown
}

/** 周报详情 DTO */
export interface WeeklyDetailDto {
    readonly found: boolean
    readonly id: number
    readonly childId: number
    readonly year: number
    readonly weekNumber: number
    readonly form: unknown
    readonly analysis: unknown
}

/** 校验年与周次 */
function validateYearWeek(year: number, weekNumber: number): void {
    if (!Number.isSafeInteger(year) || year < 2000 || year > 2100
        || !Number.isSafeInteger(weekNumber) || weekNumber < 1 || weekNumber > 53) {
        throw new ApiError('VALIDATION_FAILED', '年份或周次无效')
    }
}

/** 保存周报：先做令牌校验与表单完整性校验，再 upsert */
export async function upsertReport(
    identity: IdentityScope,
    input: UpsertWeeklyInput,
): Promise<{ readonly reportId: number; readonly smartScore: number }> {
    await assertIdentityCurrent(identity)
    validateYearWeek(input.year, input.weekNumber)
    if (!isWeeklyFormFilled(input.form)) {
        throw new ApiError('VALIDATION_FAILED', '周报内容不能全部为空')
    }
    if (input.requestId.trim().length === 0) {
        throw new ApiError('VALIDATION_FAILED', '请求标识缺失')
    }
    const childId = resolveActiveChildId(identity)
    const data = await callRpcObject('cb_weekly_upsert', {
        p_family_id: identity.familyId,
        p_child_id: childId,
        p_year: input.year,
        p_week: input.weekNumber,
        p_content: input.form,
    })
    return {
        reportId: readInt(data['reportId']) ?? 0,
        smartScore: smartGoalScore(input.form.smartGoal),
    }
}

/** 查询周报列表 */
export async function listReports(
    identity: IdentityScope,
    year: number,
    limit: number,
    offset: number,
    childIdInput?: unknown,
): Promise<{ readonly total: number; readonly items: readonly WeeklySummaryDto[] }> {
    await assertIdentityCurrent(identity)
    const childId = resolveVisibleChildId(identity, childIdInput)
    const data = await callRpcObject('cb_weekly_list', {
        p_family_id: identity.familyId,
        p_child_id: childId,
        p_year: Number.isSafeInteger(year) ? year : 0,
        p_limit: limit,
        p_offset: offset,
    })
    const items = readObjectArray(data['items']).map((item): WeeklySummaryDto => ({
        id: readInt(item['id']) ?? 0,
        year: readInt(item['year']) ?? 0,
        weekNumber: readInt(item['weekNumber']) ?? 0,
        hasAnalysis: readBool(item['hasAnalysis']),
        createdAt: item['createdAt'] ?? null,
    }))
    return { total: readInt(data['total']) ?? items.length, items }
}

/** 查询周报详情 */
export async function getReport(
    identity: IdentityScope,
    reportId: number,
): Promise<WeeklyDetailDto> {
    await assertIdentityCurrent(identity)
    if (!Number.isSafeInteger(reportId) || reportId <= 0) {
        throw new ApiError('VALIDATION_FAILED', '周报标识无效')
    }
    const data = await callRpcObject('cb_weekly_get', {
        p_family_id: identity.familyId,
        p_report_id: reportId,
    })
    if (!readBool(data['found'])) {
        return { found: false, id: 0, childId: 0, year: 0, weekNumber: 0, form: null, analysis: null }
    }
    return {
        found: true,
        id: readInt(data['id']) ?? 0,
        childId: readInt(data['childId']) ?? 0,
        year: readInt(data['year']) ?? 0,
        weekNumber: readInt(data['weekNumber']) ?? 0,
        form: data['content'] ?? null,
        analysis: data['analysis'] ?? null,
    }
}

/** 查询周报对话消息 */
export async function listMessages(
    identity: IdentityScope,
    reportId: number,
): Promise<{ readonly items: readonly { readonly id: number; readonly role: string; readonly content: string }[] }> {
    await assertIdentityCurrent(identity)
    const data = await callRpcObject('cb_weekly_messages', {
        p_family_id: identity.familyId,
        p_report_id: reportId,
    })
    const items = readObjectArray(data['items']).map((item) => ({
        id: readInt(item['id']) ?? 0,
        role: typeof item['role'] === 'string' ? item['role'] : '',
        content: typeof item['content'] === 'string' ? item['content'] : '',
    }))
    return { items }
}

/** 追加一条对话消息（用户消息由本服务写，助手回复由 worker 回写） */
export async function addMessage(
    identity: IdentityScope,
    reportId: number,
    role: 'user' | 'assistant',
    content: string,
): Promise<{ readonly messageId: number }> {
    await assertIdentityCurrent(identity)
    if (content.trim().length === 0 || content.length > 4000) {
        throw new ApiError('VALIDATION_FAILED', '消息内容无效')
    }
    const childId = resolveActiveChildId(identity)
    const data = await callRpcObject('cb_weekly_message_add', {
        p_family_id: identity.familyId,
        p_child_id: childId,
        p_report_id: reportId,
        p_role: role,
        p_content: content,
    })
    return { messageId: readInt(data['messageId']) ?? 0 }
}

/** 把周报表单序列化为 AI 分析文本：四段描述 + SMART 五维 */
function serializeWeeklyContent(form: unknown): string {
    if (typeof form !== 'object' || form === null || Array.isArray(form)) return ''
    const item = form as Record<string, unknown>
    const parts: string[] = []
    for (const key of ['learned', 'problems', 'weakPoints', 'achievements', 'improvement'] as const) {
        const value = item[key]
        if (typeof value === 'string' && value.trim().length > 0) parts.push(`${key}: ${value}`)
    }
    const smart = item['smartGoal']
    if (typeof smart === 'object' && smart !== null && !Array.isArray(smart)) {
        const goal = smart as Record<string, unknown>
        const dims = (['specific', 'measurable', 'achievable', 'relevant', 'timeBound'] as const)
            .map((key): string => typeof goal[key] === 'string' ? `${key}: ${goal[key]}` : '')
            .filter((text): boolean => text.length > 0)
        if (dims.length > 0) parts.push(`SMART: ${dims.join('; ')}`)
    }
    return parts.join('\n')
}

/** 请求 AI 分析：读价目→预扣点数→入队长任务，payload 携带周报内容供 worker 生成 */
export async function requestAnalysis(
    identity: IdentityScope,
    reportId: number,
    requestId: string,
): Promise<{ readonly taskId: number; readonly replayed: boolean; readonly creditCost: number }> {
    await assertIdentityCurrent(identity)
    if (!Number.isSafeInteger(reportId) || reportId <= 0 || requestId.trim().length === 0) {
        throw new ApiError('VALIDATION_FAILED', '周报分析请求参数无效')
    }
    const detail = await getReport(identity, reportId)
    if (!detail.found) {
        throw new ApiError('NOT_FOUND', '周报不存在')
    }
    const childId = resolveActiveChildId(identity)
    const creditCost = await readPrice('weekly_analyze', 8)
    const enqueued = await enqueuePaidAiTask({
        identity,
        childId,
        taskType: 'weekly_analyze',
        actionCode: 'weekly_analyze',
        bizId: String(reportId),
        creditCost,
        payload: { reportId, content: serializeWeeklyContent(detail.form) },
    })
    return { ...enqueued, creditCost }
}

/** 请求 AI 对话回复：先写用户消息，再读价目预扣入队 weekly_chat，回复由 worker 回写 */
export async function requestChat(
    identity: IdentityScope,
    reportId: number,
    content: string,
    requestId: string,
): Promise<{ readonly taskId: number; readonly replayed: boolean; readonly creditCost: number }> {
    await assertIdentityCurrent(identity)
    if (!Number.isSafeInteger(reportId) || reportId <= 0 || content.trim().length === 0
        || content.length > 4000 || requestId.trim().length === 0) {
        throw new ApiError('VALIDATION_FAILED', '对话参数无效')
    }
    const detail = await getReport(identity, reportId)
    if (!detail.found) {
        throw new ApiError('NOT_FOUND', '周报不存在')
    }
    const childId = resolveActiveChildId(identity)
    const creditCost = await readPrice('weekly_chat', 5)
    const balance = await getBalance(identity)
    if (balance.balance < creditCost) {
        throw new ApiError('QUOTA_EXCEEDED', 'AI 点数不足，请先补充点数')
    }
    await addMessage(identity, reportId, 'user', content)
    const messages = await listMessages(identity, reportId)
    const history = messages.items
        .map((item): string => `${item.role}: ${item.content}`)
        .slice(-8)
    const enqueued = await enqueuePaidAiTask({
        identity,
        childId,
        taskType: 'weekly_chat',
        actionCode: 'weekly_chat',
        bizId: `${reportId}:${requestId}`,
        creditCost,
        payload: { reportId, content: serializeWeeklyContent(detail.form), history },
    })
    return { ...enqueued, creditCost }
}
