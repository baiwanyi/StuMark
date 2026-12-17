/**
 * creditReconcile 任务：每日账务恒等式校验，只读账户余额并返回异常计数供告警。
 * 复用约定：窗口判定复用 lib/schedule-rules，数据访问走 lib/db 的 RPC。
 * 关键约束：对账只读不写；异常计数 > 0 时抛错以便调度器记为失败并触发外部告警；
 * 幂等无需额外锁（纯读），重复执行结果一致。
 */
import { type ScheduledTask } from 'cloudbaseone/runtime/core'
import { callRpcObject } from '../lib/db'
import { isDailyTaskDue } from '../lib/schedule-rules'

/** 账务对账任务：最小间隔 1 分钟，shouldRun 收敛到每日一次 */
export const creditReconcileTask: ScheduledTask = {
    name: 'creditReconcile',
    intervalMs: 60_000,
    shouldRun: (scheduledAt: number): boolean => isDailyTaskDue(scheduledAt),
    run: async (): Promise<void> => {
        const data = await callRpcObject('cb_jobs_credit_reconcile', {})
        const anomalies = data['anomalies']
        if (typeof anomalies === 'number' && anomalies > 0) {
            throw new Error(`账务对账发现 ${anomalies} 个异常账户`)
        }
    },
}
