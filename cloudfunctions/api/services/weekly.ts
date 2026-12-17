/**
 * weekly 域服务：周报 CRUD、对话消息与 AI 分析任务入队，数据走参数化 RPC 并按家庭+孩子隔离。
 * 复用约定：周报表单形状与 @shared-types/weekly 对齐，SMART 完整度复用 @shared-utils/weekly 纯函数；
 * 令牌版本二次校验复用 family 服务；AI 分析/对话属扣点长任务，统一入队由 jobs worker 处理。
 * 关键约束：目标孩子由 actAs 解析，不接受客户端自报；AI 产出不在此生成，只落 worker 回写的分析；
 * 返回 DTO 只含白名单字段，不暴露数据库行。
 */
import { type WeeklyForm } from '@shared-types/weekly'
import { isWeeklyFormFilled, smartGoalScore } from '@shared-utils/weekly'
import { assertIdentityCurrent } from './family'
import { ApiError } from '../lib/errors'
import { callRpcObject, readBool, readInt, readObjectArray } from '../lib/rpc'
import { type IdentityScope, resolveActiveChildId } from '../lib/scope'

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
): Promise<{ readonly total: number; readonly items: readonly WeeklySummaryDto[] }> {
    await assertIdentityCurrent(identity)
    const childId = resolveActiveChildId(identity)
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
        form: data['form'] ?? null,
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

/** 请求 AI 分析：入队长任务，点数预扣由 worker 流程处理前的服务层完成 */
export async function requestAnalysis(
    identity: IdentityScope,
    reportId: number,
    requestId: string,
): Promise<{ readonly taskId: number; readonly replayed: boolean }> {
    await assertIdentityCurrent(identity)
    const childId = resolveActiveChildId(identity)
    const data = await callRpcObject('cb_ai_task_enqueue', {
        p_family_id: identity.familyId,
        p_child_id: childId,
        p_task_type: 'weekly_analyze',
        p_payload: { reportId },
        p_idempotency_key: `weekly-analyze:${identity.familyId}:${reportId}:${requestId}`,
    })
    return {
        taskId: readInt(data['taskId']) ?? 0,
        replayed: readBool(data['replayed']),
    }
}
