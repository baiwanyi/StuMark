/**
 * point 域服务：积分流水分页查询与月度汇总查询，复用 lib/points 的月结纯规则与 RPC 数据访问。
 * 复用约定：数据经 cb_point_list / cb_month_summary_get RPC 获取，租户边界用 family_id+child_id 强制过滤；
 * 目标孩子经 lib/scope 的 resolveVisibleChildId 校验：未传回落到 actAs 结果，传入须在可见集合内。
 * 关键约束：每条查询先做令牌版本二次校验；越界孩子按 NOT_FOUND；返回 DTO 只含白名单字段；月结不存在时 found=false。
 */
import { toMonthKey } from '@shared-utils/date'
import { assertIdentityCurrent } from './family'
import { callRpcObject, readInt, readObjectArray } from '../lib/rpc'
import { type IdentityScope, resolveVisibleChildId } from '../lib/scope'

/** 积分记录 DTO */
export interface PointRecordDto {
    readonly id: number
    readonly type: string
    readonly amount: number
    readonly reason: string
    readonly ruleName: string
    readonly createdAt: unknown
}

/** 月结查询 DTO */
export interface MonthSummaryDto {
    readonly found: boolean
    readonly month: string
    readonly basePoints: number
    readonly totalEarn: number
    readonly totalDeduct: number
    readonly balance: number
}

/** 分页参数校验：limit 1-100，offset 非负 */
export function normalizePaging(limit: unknown, offset: unknown): { readonly limit: number; readonly offset: number } {
    const parsedLimit = typeof limit === 'number' && Number.isSafeInteger(limit) ? limit : 20
    const parsedOffset = typeof offset === 'number' && Number.isSafeInteger(offset) ? offset : 0
    return {
        limit: Math.min(100, Math.max(1, parsedLimit)),
        offset: Math.max(0, parsedOffset),
    }
}

/** 查询积分流水：目标孩子由 actAs 解析 */
export async function listPoints(
    identity: IdentityScope,
    paging: { readonly limit: number; readonly offset: number },
    childIdInput?: unknown,
): Promise<{ readonly total: number; readonly items: readonly PointRecordDto[] }> {
    await assertIdentityCurrent(identity)
    const childId = resolveVisibleChildId(identity, childIdInput)
    const data = await callRpcObject('cb_point_list', {
        p_family_id: identity.familyId,
        p_child_id: childId,
        p_limit: paging.limit,
        p_offset: paging.offset,
    })
    const items = readObjectArray(data['items']).map((item): PointRecordDto => ({
        id: readInt(item['id']) ?? 0,
        type: typeof item['type'] === 'string' ? item['type'] : '',
        amount: typeof item['amount'] === 'number' ? item['amount'] : 0,
        reason: typeof item['reason'] === 'string' ? item['reason'] : '',
        ruleName: typeof item['ruleName'] === 'string' ? item['ruleName'] : '',
        createdAt: item['createdAt'] ?? null,
    }))
    return { total: readInt(data['total']) ?? items.length, items }
}

/** 查询月度汇总：月份可由客户端指定，缺省取当前 UTC 月 */
export async function getMonthSummary(
    identity: IdentityScope,
    monthInput: unknown,
    childIdInput?: unknown,
): Promise<MonthSummaryDto> {
    await assertIdentityCurrent(identity)
    const childId = resolveVisibleChildId(identity, childIdInput)
    const month = typeof monthInput === 'string' && /^\d{4}-\d{2}$/u.test(monthInput)
        ? monthInput
        : toMonthKey(Date.now())
    const data = await callRpcObject('cb_month_summary_get', {
        p_family_id: identity.familyId,
        p_child_id: childId,
        p_month: month,
    })
    if (data['found'] !== true) {
        return { found: false, month, basePoints: 0, totalEarn: 0, totalDeduct: 0, balance: 0 }
    }
    return {
        found: true,
        month,
        basePoints: readInt(data['basePoints']) ?? 0,
        totalEarn: readInt(data['totalEarn']) ?? 0,
        totalDeduct: readInt(data['totalDeduct']) ?? 0,
        balance: readInt(data['balance']) ?? 0,
    }
}
