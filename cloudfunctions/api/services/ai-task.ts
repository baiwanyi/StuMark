/**
 * ai-task 服务：AI 异步任务状态查询，供各域入队后的前端轮询共用。
 * 复用约定：任务状态经 cb_ai_task_get RPC 读取并白名单收窄；令牌版本二次校验复用 family 服务。
 * 关键约束：按 family_id 强制隔离，跨家庭任务按 NOT_FOUND；产出结果原样回传但不含内部错误堆栈。
 */
import { assertIdentityCurrent } from './family'
import { ApiError } from '../lib/errors'
import { callRpcObject, readInt } from '../lib/rpc'
import { type IdentityScope } from '../lib/scope'

/** 任务状态 DTO */
export interface AiTaskDto {
    readonly found: boolean
    readonly id: number
    readonly taskType: string
    readonly status: string
    readonly result: unknown
    readonly error: string
}

/** 查询任务状态 */
export async function getTask(
    identity: IdentityScope,
    taskId: number,
): Promise<AiTaskDto> {
    await assertIdentityCurrent(identity)
    if (!Number.isSafeInteger(taskId) || taskId <= 0) {
        throw new ApiError('VALIDATION_FAILED', '任务标识无效')
    }
    const data = await callRpcObject('cb_ai_task_get', {
        p_family_id: identity.familyId,
        p_task_id: taskId,
    })
    if (data['found'] !== true) {
        return { found: false, id: 0, taskType: '', status: '', result: null, error: '' }
    }
    return {
        found: true,
        id: readInt(data['id']) ?? 0,
        taskType: typeof data['taskType'] === 'string' ? data['taskType'] : '',
        status: typeof data['status'] === 'string' ? data['status'] : '',
        result: data['result'] ?? null,
        error: typeof data['error'] === 'string' ? data['error'] : '',
    }
}
