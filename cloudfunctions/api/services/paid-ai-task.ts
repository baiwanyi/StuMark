/**
 * 付费 AI 任务公共入队：按动作读价目、校验余额、预扣点数并入队，供作业与周报等域共用。
 * 复用约定：余额校验复用 quota 服务，账本预扣复用 lib/credit 的 applyLedger 与 buildIdempotencyKey，
 * 任务入队经 cb_ai_task_enqueue 参数化 RPC，返回值由 lib/rpc 收窄。
 * 关键约束：余额不足抛 QUOTA_EXCEEDED 且不写流水；预扣流水 ID 写入 payload._reserveLedgerId 供 worker 结算/退点定位；
 * 幂等键区分 reserve 与 enqueue 两阶段，同一业务请求重复触发不重复扣点。
 */
import { getBalance } from './quota'
import { applyLedger, buildIdempotencyKey } from '../lib/credit'
import { ApiError } from '../lib/errors'
import { callRpcObject, readBool, readInt, readObjectArray } from '../lib/rpc'
import { type IdentityScope } from '../lib/scope'

/** 付费 AI 入队入参 */
export interface EnqueuePaidAiTaskInput {
    readonly identity: IdentityScope
    readonly childId: number
    readonly taskType: string
    readonly actionCode: string
    readonly bizId: string
    readonly creditCost: number
    readonly payload: Record<string, unknown>
}

/** 通用付费 AI 入队：读价目由调用方完成后传入 creditCost */
export async function enqueuePaidAiTask(
    input: EnqueuePaidAiTaskInput,
): Promise<{ readonly taskId: number; readonly replayed: boolean }> {
    const balance = await getBalance(input.identity)
    if (balance.balance < input.creditCost) {
        throw new ApiError('QUOTA_EXCEEDED', 'AI 点数不足，请先补充点数')
    }
    const reserved = await applyLedger({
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
        p_payload: { ...input.payload, _reserveLedgerId: reserved.ledgerId, creditCost: input.creditCost },
        p_idempotency_key: buildIdempotencyKey(input.identity.familyId, input.taskType, input.bizId, 'enqueue'),
    })
    return {
        taskId: readInt(data['taskId']) ?? 0,
        replayed: readBool(data['replayed']),
    }
}

/** 读取当前生效的 AI 动作点数：价目缺失或非法时用兜底值 */
export async function readPrice(actionCode: string, fallback: number): Promise<number> {
    const data = await callRpcObject('cb_credit_price_list', {})
    const items = readObjectArray(data['items'])
    const price = items.find((item): boolean => item['actionCode'] === actionCode)
    const cost = price === undefined ? null : readInt(price['creditCost'])
    return cost !== null && cost > 0 ? cost : fallback
}
