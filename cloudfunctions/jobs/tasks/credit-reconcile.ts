/**
 * creditReconcile 任务：每日三方恒等式校验，不平衡写审计并冻结账户扣点，异常计数供告警。
 * 复用约定：窗口判定复用 lib/schedule-rules，批量大小来自 lib/config，数据访问走 lib/db 的 RPC。
 * 关键约束：对账在数据库端按家庭原子完成，冻结与审计同事务；异常计数 > 0 时抛错由调度器记失败并告警；
 * 单次限量避免长事务，重复执行对已冻结账户仍可检出差异但不会重复扣点。
 */
import { type ScheduledTask } from 'cloudbaseone/runtime/core'
import { getJobsConfig } from '../lib/config'
import { callRpcObject } from '../lib/db'
import { isDailyTaskDue } from '../lib/schedule-rules'

/** 账务对账任务：最小间隔 1 分钟，shouldRun 收敛到每日一次 */
export const creditReconcileTask: ScheduledTask = {
    name: 'creditReconcile',
    intervalMs: 60_000,
    shouldRun: (scheduledAt: number): boolean => isDailyTaskDue(scheduledAt),
    run: async (): Promise<void> => {
        const data = await callRpcObject('cb_jobs_credit_reconcile', {
            p_limit: getJobsConfig().batchSize,
        })
        const anomalies = data['anomalies']
        if (typeof anomalies === 'number' && anomalies > 0) {
            throw new Error(`账务对账发现 ${anomalies} 个异常账户`)
        }
    },
}
