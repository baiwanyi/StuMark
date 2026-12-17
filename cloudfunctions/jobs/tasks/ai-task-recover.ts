/**
 * aiTaskRecover 任务：每 5 分钟回收租约超时的 running AI 任务，未达上限回到待领取，达上限终止并退点。
 * 复用约定：回收与退点走 cb_ai_task_recover_* RPC（行锁 SKIP LOCKED + 幂等），批量大小来自 lib/config；
 * 时间窗口判定复用 lib/schedule-rules，数据访问走 lib/db 的 callRpcObject。
 * 关键约束：单次限量避免长事务；退点幂等键由任务 ID 派生，重复触发不重复退款；
 * 单条任务失败不影响其余任务，失败由调度器归一为失败摘要。
 */
import { type ScheduledTask } from 'cloudbaseone/runtime/core'
import { getJobsConfig } from '../lib/config'
import { callRpcObject } from '../lib/db'

/** 视为超时的租约缓冲：租约过期 1 分钟后才回收，避免与仍在执行的工作重叠 */
const STALE_BUFFER_MS = 60_000

/** 从 RPC jsonb 结果读取超时任务条目 */
interface RecoveredTask {
    readonly id: number
    readonly status: string
    readonly familyId: number
    readonly cost: number
}

/** 读取超时任务列表，只保留字段合法条目 */
function readRecovered(value: unknown): RecoveredTask[] {
    if (!Array.isArray(value)) return []
    const result: RecoveredTask[] = []
    for (const item of value) {
        if (typeof item !== 'object' || item === null || Array.isArray(item)) continue
        const row = item as Record<string, unknown>
        const id = row['id']
        const status = row['status']
        const familyId = row['familyId']
        if (typeof id !== 'number' || typeof status !== 'string' || typeof familyId !== 'number') continue
        const payload = row['payload']
        let cost = 0
        if (typeof payload === 'object' && payload !== null && !Array.isArray(payload)) {
            const raw = (payload as Record<string, unknown>)['creditCost']
            if (typeof raw === 'number' && raw > 0) cost = raw
        }
        result.push({ id, status, familyId, cost })
    }
    return result
}

/** AI 任务兜底：最小间隔 1 分钟，每 5 分钟执行一次回收 */
export const aiTaskRecoverTask: ScheduledTask = {
    name: 'aiTaskRecover',
    intervalMs: 60_000,
    shouldRun: (scheduledAt: number): boolean => new Date(scheduledAt).getUTCMinutes() % 5 === 0,
    run: async (context): Promise<void> => {
        const staleBefore = new Date(context.scheduledAt - STALE_BUFFER_MS).toISOString()
        const data = await callRpcObject('cb_ai_task_recover_stale', {
            p_stale_before: staleBefore,
            p_limit: getJobsConfig().batchSize,
        })
        const recovered = readRecovered(data['items'])
        for (const task of recovered) {
            if (task.status !== 'failed' || task.cost <= 0) continue
            await callRpcObject('cb_ai_task_recover_refund', {
                p_family_id: task.familyId,
                p_task_id: task.id,
                p_cost: task.cost,
            })
        }
    },
}
