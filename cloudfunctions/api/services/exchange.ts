/**
 * exchange 域服务：兑换记录查询、兑换申请、撤销与积分预支申请，把金额规则收敛为纯函数并走参数化 RPC。
 * 复用约定：兑换/预支写入走 cb_exchange_* / cb_advance_create RPC，幂等键由 lib/points 的构造规则生成；
 * 目标孩子由 lib/scope 解析；令牌版本二次校验复用 family 服务。
 * 关键约束：兑换项类型与积分为白名单校验；预支金额 10~9999、分期 1~12；还款总额按固定公式计算且在服务端定稿。
 */
import { assertIdentityCurrent } from './family'
import { ApiError } from '../lib/errors'
import { buildPointIdempotencyKey } from '../lib/points'
import { callRpcObject, readBool, readInt, readObjectArray } from '../lib/rpc'
import { type IdentityScope, resolveActiveChildId, resolveVisibleChildId } from '../lib/scope'

/** 兑换申请入参 */
export interface CreateExchangeInput {
    readonly itemType: string
    readonly pointsCost: number
    readonly detail: string
    readonly requestId: string
}

/** 预支申请入参 */
export interface CreateAdvanceInput {
    readonly amount: number
    readonly installments: number
    readonly reason: string
    readonly requestId: string
}

/** 计算预支还款总额：本金 + 本金/分期 × 0.1 × 分期 = 本金 × 1.1 */
export function computeRepayment(amount: number): number {
    return Math.round(amount * 1.1)
}

/** 校验兑换项类型 */
export function isValidExchangeItem(itemType: unknown): itemType is 'entertainment' | 'cash' {
    return itemType === 'entertainment' || itemType === 'cash'
}

/** 兑换记录 DTO */
export interface ExchangeRecordDto {
    readonly id: number
    readonly itemType: string
    readonly pointsCost: number
    readonly detail: string
    readonly status: string
    readonly createdAt: unknown
}

/** 查询兑换记录：读查询可按 childId 切换孩子，缺省回落到当前生效孩子 */
export async function listExchanges(
    identity: IdentityScope,
    limit: number,
    offset: number,
    childIdInput?: unknown,
): Promise<{ readonly total: number; readonly items: readonly ExchangeRecordDto[] }> {
    await assertIdentityCurrent(identity)
    const childId = resolveVisibleChildId(identity, childIdInput)
    const data = await callRpcObject('cb_exchange_list', {
        p_family_id: identity.familyId,
        p_child_id: childId,
        p_limit: limit,
        p_offset: offset,
    })
    const items = readObjectArray(data['items']).map((item): ExchangeRecordDto => ({
        id: readInt(item['id']) ?? 0,
        itemType: typeof item['itemType'] === 'string' ? item['itemType'] : '',
        pointsCost: readInt(item['pointsCost']) ?? 0,
        detail: typeof item['detail'] === 'string' ? item['detail'] : '',
        status: typeof item['status'] === 'string' ? item['status'] : '',
        createdAt: item['createdAt'] ?? null,
    }))
    return { total: readInt(data['total']) ?? items.length, items }
}

/** 申请兑换：校验入参后调用原子 RPC，返回兑换 ID */
export async function createExchange(
    identity: IdentityScope,
    input: CreateExchangeInput,
): Promise<{ readonly exchangeId: number | null; readonly replayed: boolean }> {
    await assertIdentityCurrent(identity)
    if (!isValidExchangeItem(input.itemType)) {
        throw new ApiError('VALIDATION_FAILED', '兑换项类型无效')
    }
    if (!Number.isSafeInteger(input.pointsCost) || input.pointsCost <= 0) {
        throw new ApiError('VALIDATION_FAILED', '消耗积分必须为正整数')
    }
    if (input.requestId.trim().length === 0) {
        throw new ApiError('VALIDATION_FAILED', '请求标识缺失')
    }
    const childId = resolveActiveChildId(identity)
    const idempotencyKey = buildPointIdempotencyKey(
        identity.familyId, childId, 'exchange', null, input.itemType, input.requestId,
    )
    const data = await callRpcObject('cb_exchange_create', {
        p_family_id: identity.familyId,
        p_child_id: childId,
        p_item_type: input.itemType,
        p_points_cost: input.pointsCost,
        p_detail: input.detail,
        p_idempotency_key: idempotencyKey,
    })
    return {
        exchangeId: readInt(data['exchangeId']),
        replayed: readBool(data['replayed']),
    }
}

/** 撤销兑换：仅本人家庭+孩子的 active 兑换可撤销，返还积分流水由 RPC 写入 */
export async function revokeExchange(
    identity: IdentityScope,
    exchangeId: number,
    requestId: string,
): Promise<{ readonly revoked: boolean }> {
    await assertIdentityCurrent(identity)
    if (!Number.isSafeInteger(exchangeId) || exchangeId <= 0) {
        throw new ApiError('VALIDATION_FAILED', '兑换记录标识无效')
    }
    const childId = resolveActiveChildId(identity)
    const idempotencyKey = buildPointIdempotencyKey(
        identity.familyId, childId, 'exchange_revoke', exchangeId, 'exchange', requestId,
    )
    const data = await callRpcObject('cb_exchange_revoke', {
        p_family_id: identity.familyId,
        p_child_id: childId,
        p_exchange_id: exchangeId,
        p_idempotency_key: idempotencyKey,
    })
    return { revoked: readBool(data['revoked']) }
}

/** 申请预支：服务端校验金额与分期、计算还款总额后写入 */
export async function createAdvance(
    identity: IdentityScope,
    input: CreateAdvanceInput,
): Promise<{ readonly advanceId: number | null; readonly replayed: boolean }> {
    await assertIdentityCurrent(identity)
    if (!Number.isSafeInteger(input.amount) || input.amount < 10 || input.amount > 9999) {
        throw new ApiError('VALIDATION_FAILED', '预支积分须在 10 到 9999 之间')
    }
    if (!Number.isSafeInteger(input.installments) || input.installments < 1 || input.installments > 12) {
        throw new ApiError('VALIDATION_FAILED', '分期数须在 1 到 12 之间')
    }
    const childId = resolveActiveChildId(identity)
    const idempotencyKey = buildPointIdempotencyKey(
        identity.familyId, childId, 'advance', null, 'advance', input.requestId,
    )
    const data = await callRpcObject('cb_advance_create', {
        p_family_id: identity.familyId,
        p_child_id: childId,
        p_amount: input.amount,
        p_total_repayment: computeRepayment(input.amount),
        p_installments: input.installments,
        p_reason: input.reason,
        p_idempotency_key: idempotencyKey,
    })
    return {
        advanceId: readInt(data['advanceId']),
        replayed: readBool(data['replayed']),
    }
}
