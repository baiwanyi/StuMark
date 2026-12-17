/**
 * api 成长积分：积分流水写入封装与月度结算纯计算，复用共享积分规则并保持流水只追加。
 * 复用约定：金额与合计复用 @shared-utils/points；月份键与月初时间复用 @shared-utils/date；
 * 流水写入走 lib/db 的参数化 RPC（cb_point_append），不在此拼接 SQL 或持连接。
 * 关键约束：积分可为负（扣分），但须为安全整数；每条流水带业务幂等键；
 * 月结公式固定为「基准分 + 上月净变化」，余额下限按特权最低分判断由上层处理。
 */
import { toMonthKey } from '@shared-utils/date'
import { isValidPointsAmount, sumPointAmounts } from '@shared-utils/points'
import { canonicalJson } from 'cloudbaseone/runtime/middleware'
import { ApiError } from './errors'

/** 月度结算输入：基准分与当月加/扣分记录 */
export interface MonthSettleInput {
    readonly basePoints: number
    readonly month: string
    readonly records: readonly { readonly amount: number }[]
}

/** 月度结算结果 */
export interface MonthSettleResult {
    readonly month: string
    readonly totalEarn: number
    readonly totalDeduct: number
    readonly netChange: number
    readonly balance: number
}

/** 积分流水写入参数 */
export interface PointAppendInput {
    readonly familyId: number
    readonly childId: number
    readonly type: string
    readonly amount: number
    readonly reason: string
    readonly ruleName: string
    readonly relatedId: number | null
    readonly relatedType: string
    readonly requestId: string
}

/** 判断是否为合法积分变动（可正可负的安全整数，且非 0） */
export function isValidPointChange(value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value !== 0
}

/** 计算月度结算：加分与扣分分列累计，净变化为合计；余额不得低于 0 */
export function computeMonthSettle(input: MonthSettleInput): MonthSettleResult {
    if (!isValidPointsAmount(input.basePoints)) {
        throw new ApiError('VALIDATION_FAILED', '基准积分无效')
    }
    let totalEarn = 0
    let totalDeduct = 0
    for (const record of input.records) {
        if (!isValidPointChange(record.amount)) {
            throw new ApiError('VALIDATION_FAILED', '积分流水存在非法金额')
        }
        if (record.amount > 0) {
            totalEarn += record.amount
        } else {
            totalDeduct += -record.amount
        }
    }
    const netChange = sumPointAmounts([{ amount: totalEarn }, { amount: -totalDeduct }])
    return {
        month: input.month,
        totalEarn,
        totalDeduct,
        netChange,
        balance: Math.max(0, input.basePoints + netChange),
    }
}

/** 由时间戳取 UTC 月份键，供月结与查询对齐 */
export function monthKeyOf(timestampMs: number): string {
    return toMonthKey(timestampMs)
}

/** 构造积分流水幂等键 */
export function buildPointIdempotencyKey(
    familyId: number,
    childId: number,
    type: string,
    relatedId: number | null,
    relatedType: string,
    requestId: string,
): string {
    return canonicalJson({ familyId, childId, type, relatedId, relatedType, requestId })
}

/** 追加一条积分流水，返回流水 ID 与是否为新增 */
export async function appendPointRecord(
    input: PointAppendInput,
): Promise<{ readonly id: number; readonly appended: boolean }> {
    if (!isValidPointChange(input.amount)) {
        throw new ApiError('VALIDATION_FAILED', '积分变动必须为非零整数')
    }
    if (!Number.isSafeInteger(input.familyId) || input.familyId < 0
        || !Number.isSafeInteger(input.childId) || input.childId < 0) {
        throw new ApiError('VALIDATION_FAILED', '家庭或孩子标识无效')
    }
    const idempotencyKey = buildPointIdempotencyKey(
        input.familyId,
        input.childId,
        input.type,
        input.relatedId,
        input.relatedType,
        input.requestId,
    )
    const { getRpcClient } = await import('./db')
    const response = await getRpcClient().rpc('cb_point_append', {
        p_family_id: input.familyId,
        p_child_id: input.childId,
        p_type: input.type,
        p_amount: input.amount,
        p_reason: input.reason,
        p_rule_name: input.ruleName,
        p_related_id: input.relatedId,
        p_related_type: input.relatedType,
        p_idempotency_key: idempotencyKey,
    })
    if (response.error !== null && response.error !== undefined) {
        throw new ApiError('INTERNAL_ERROR', '积分流水写入失败')
    }
    const data = response.data
    if (typeof data !== 'object' || data === null || Array.isArray(data)) {
        throw new ApiError('INTERNAL_ERROR', '积分流水写入失败')
    }
    const record = data as Record<string, unknown>
    const id = record['id']
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 0) {
        throw new ApiError('INTERNAL_ERROR', '积分流水写入失败')
    }
    return { id, appended: record['appended'] === true }
}
