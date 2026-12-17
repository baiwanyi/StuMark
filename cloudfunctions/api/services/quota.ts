/**
 * quota 域服务：点数账户余额、流水与生效价目查询，全部只读且走参数化 RPC。
 * 复用约定：数据经 cb_credit_balance / cb_credit_ledger_list / cb_credit_price_list RPC 获取；
 * 余额属于家庭维度，流水同样按家庭过滤；令牌版本二次校验复用 family 服务。
 * 关键约束：余额账户以家庭为主体，孩子通过家庭归属访问；返回 DTO 只含白名单字段；
 * 价目只返回当前生效版本，不暴露历史与公告内部字段。
 */
import { assertIdentityCurrent } from './family'
import { normalizePaging } from './point'
import { callRpcObject, readInt, readObjectArray } from '../lib/rpc'
import { type IdentityScope } from '../lib/scope'

/** 点数账户余额 DTO */
export interface CreditBalanceDto {
    readonly balance: number
    readonly frozen: number
    readonly version: number
}

/** 点数流水 DTO */
export interface CreditLedgerDto {
    readonly id: number
    readonly direction: string
    readonly amount: number
    readonly balanceAfter: number
    readonly bizType: string
    readonly createdAt: unknown
}

/** 价目项 DTO */
export interface CreditPriceDto {
    readonly actionCode: string
    readonly creditCost: number
    readonly version: string
}

/** 点数批次 DTO */
export interface CreditBatchDto {
    readonly id: number
    readonly source: string
    readonly remaining: number
    readonly total: number
    readonly expiresAt: unknown
    readonly expiringSoon: boolean
}

/** 即将过期提醒窗口（天）：与消费积分规则 A5 的提前提醒口径一致 */
const EXPIRING_SOON_DAYS = 7

/** 查询点数余额：账户主体为家庭 */
export async function getBalance(identity: IdentityScope): Promise<CreditBalanceDto> {
    await assertIdentityCurrent(identity)
    const data = await callRpcObject('cb_credit_balance', { p_family_id: identity.familyId })
    return {
        balance: readInt(data['balance']) ?? 0,
        frozen: readInt(data['frozen']) ?? 0,
        version: readInt(data['version']) ?? 0,
    }
}

/** 查询点数流水：按家庭过滤并分页 */
export async function listLedger(
    identity: IdentityScope,
    limit: unknown,
    offset: unknown,
): Promise<{ readonly total: number; readonly items: readonly CreditLedgerDto[] }> {
    await assertIdentityCurrent(identity)
    const paging = normalizePaging(limit, offset)
    const data = await callRpcObject('cb_credit_ledger_list', {
        p_family_id: identity.familyId,
        p_limit: paging.limit,
        p_offset: paging.offset,
    })
    const items = readObjectArray(data['items']).map((item): CreditLedgerDto => ({
        id: readInt(item['id']) ?? 0,
        direction: typeof item['direction'] === 'string' ? item['direction'] : '',
        amount: readInt(item['amount']) ?? 0,
        balanceAfter: readInt(item['balanceAfter']) ?? 0,
        bizType: typeof item['bizType'] === 'string' ? item['bizType'] : '',
        createdAt: item['createdAt'] ?? null,
    }))
    return { total: readInt(data['total']) ?? items.length, items }
}

/** 查询有效批次构成：即将过期优先、到期时间升序，提醒标记由服务端计算 */
export async function listBatches(identity: IdentityScope): Promise<{ readonly items: readonly CreditBatchDto[] }> {
    await assertIdentityCurrent(identity)
    const data = await callRpcObject('cb_credit_batch_list', {
        p_family_id: identity.familyId,
        p_now: new Date().toISOString(),
        p_soon_days: EXPIRING_SOON_DAYS,
    })
    const items = readObjectArray(data['items']).map((item): CreditBatchDto => ({
        id: readInt(item['id']) ?? 0,
        source: typeof item['source'] === 'string' ? item['source'] : '',
        remaining: readInt(item['remaining']) ?? 0,
        total: readInt(item['total']) ?? 0,
        expiresAt: item['expiresAt'] ?? null,
        expiringSoon: item['expiringSoon'] === true,
    }))
    return { items }
}

/** 查询当前生效价目表 */
export async function listPrices(identity: IdentityScope): Promise<{ readonly items: readonly CreditPriceDto[] }> {
    await assertIdentityCurrent(identity)
    const data = await callRpcObject('cb_credit_price_list', {})
    const items = readObjectArray(data['items']).map((item): CreditPriceDto => ({
        actionCode: typeof item['actionCode'] === 'string' ? item['actionCode'] : '',
        creditCost: readInt(item['creditCost']) ?? 0,
        version: typeof item['version'] === 'string' ? item['version'] : '',
    }))
    return { items }
}
