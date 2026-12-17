/**
 * api 点数账本：把方向规则收敛为纯函数，经参数化 RPC 调用数据库原子应用（幂等 + CAS + 非负约束）。
 * 复用约定：金额校验复用 @shared-utils/credit 的 isValidCreditAmount；幂等键与请求标识复用
 * cloudbaseone/runtime/middleware 的 canonicalJson；RPC 端口由 lib/db 提供，业务不持连接。
 * 关键约束：流水只追加，补偿/过期以反向方向表达；每笔写入必带 idempotency_key；
 * 余额与冻结额由数据库快照返回，调用方不得自行累加历史流水作为余额。
 */
import { isValidCreditAmount } from '@shared-utils/credit'
import { canonicalJson } from 'cloudbaseone/runtime/middleware'
import { ApiError } from './errors'

/** 账本方向：与 credit_ledger.direction 约束一致 */
export type LedgerDirection =
    | 'grant' | 'topup' | 'trial' | 'compensation'
    | 'reserve' | 'debit' | 'refund' | 'expire' | 'adjust'

/** 余额变更量：对可用余额与冻结额各施加一个增量 */
export interface LedgerDelta {
    readonly balanceDelta: number
    readonly frozenDelta: number
}

/** 账本应用结果：数据库事务后的余额快照与幂等标记 */
export interface LedgerApplyResult {
    readonly balance: number
    readonly frozen: number
    readonly version: number
    readonly ledgerId: number
    readonly applied: boolean
}

/** 账本写入参数 */
export interface LedgerApplyInput {
    readonly familyId: number
    readonly direction: LedgerDirection
    readonly amount: number
    readonly bizType: string
    readonly bizId: string
    readonly idempotencyKey: string
    readonly priceListVersion?: string
    readonly platform?: string
    readonly batchId?: number | null
    /** debit/refund 定位原 reserve 流水，用于批次占用释放/回补 */
    readonly reserveLedgerId?: number | null
}

/** 由方向推导余额变更：发放类增可用，预扣移入冻结，结算减冻结，退回返可用，过期减可用 */
export function computeLedgerDelta(direction: LedgerDirection, amount: number): LedgerDelta {
    switch (direction) {
        case 'grant':
        case 'topup':
        case 'trial':
        case 'compensation':
            return { balanceDelta: amount, frozenDelta: 0 }
        case 'reserve':
            return { balanceDelta: -amount, frozenDelta: amount }
        case 'debit':
            return { balanceDelta: 0, frozenDelta: -amount }
        case 'refund':
            return { balanceDelta: amount, frozenDelta: -amount }
        case 'expire':
            return { balanceDelta: -amount, frozenDelta: 0 }
        case 'adjust':
            return { balanceDelta: amount, frozenDelta: 0 }
    }
}

/** 构造标准化幂等键：同一业务对象与请求只结算一次 */
export function buildIdempotencyKey(
    familyId: number,
    bizType: string,
    bizId: string,
    requestId: string,
): string {
    return canonicalJson({ familyId, bizType, bizId, requestId })
}

/** 读取 rpc 返回的 data 对象，形状非法抛错 */
function readResultObject(value: unknown): Record<string, unknown> {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        throw new ApiError('INTERNAL_ERROR', '账本写入失败')
    }
    return value as Record<string, unknown>
}

/** 读取结果中的非负整数字段 */
function readResultInt(source: Record<string, unknown>, key: string): number {
    const value = source[key]
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
        throw new ApiError('INTERNAL_ERROR', '账本写入失败')
    }
    return value
}

/** 应用一笔账本流水：校验金额后调用 cb_credit_apply，返回余额快照 */
export async function applyLedger(input: LedgerApplyInput): Promise<LedgerApplyResult> {
    if (!isValidCreditAmount(input.amount) || input.amount === 0) {
        throw new ApiError('VALIDATION_FAILED', '点数必须为正整数')
    }
    if (!Number.isSafeInteger(input.familyId) || input.familyId < 0) {
        throw new ApiError('VALIDATION_FAILED', '家庭标识无效')
    }
    const delta = computeLedgerDelta(input.direction, input.amount)
    const { getRpcClient } = await import('./db')
    const response = await getRpcClient().rpc('cb_credit_apply', {
        p_family_id: input.familyId,
        p_balance_delta: delta.balanceDelta,
        p_frozen_delta: delta.frozenDelta,
        p_idempotency_key: input.idempotencyKey,
        p_direction: input.direction,
        p_biz_type: input.bizType,
        p_biz_id: input.bizId,
        p_amount: input.amount,
        p_price_list_version: input.priceListVersion ?? '',
        p_platform: input.platform ?? '',
        p_batch_id: input.batchId ?? null,
        p_reserve_ledger_id: input.reserveLedgerId ?? null,
    })
    if (response.error !== null && response.error !== undefined) {
        throw new ApiError('INTERNAL_ERROR', '账本写入失败')
    }
    const data = readResultObject(response.data)
    const isApplied = data['applied'] === true
    return {
        balance: readResultInt(data, 'balance'),
        frozen: readResultInt(data, 'frozen'),
        version: readResultInt(data, 'version'),
        ledgerId: readResultInt(data, 'ledger_id'),
        applied: isApplied,
    }
}

/** 确保账户存在：幂等创建零余额账户，供首次发放前调用 */
export async function ensureCreditAccount(familyId: number): Promise<void> {
    if (!Number.isSafeInteger(familyId) || familyId < 0) {
        throw new ApiError('VALIDATION_FAILED', '家庭标识无效')
    }
    const { getRpcClient } = await import('./db')
    const response = await getRpcClient().rpc('cb_credit_ensure_account', { p_family_id: familyId })
    if (response.error !== null && response.error !== undefined) {
        throw new ApiError('INTERNAL_ERROR', '账户初始化失败')
    }
}
