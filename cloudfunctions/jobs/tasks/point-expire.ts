/**
 * pointExpire 任务：每日 03:00 UTC 后扫描已过期点数批次，写 expire 流水并封存批次。
 * 复用约定：窗口判定复用 lib/schedule-rules，批量大小来自 lib/config，数据访问走 lib/db 的 RPC。
 * 关键约束：过期以反向流水表达不删历史；幂等键由批次 ID 派生，重复触发不会重复扣减；
 * 单次扫描限量避免长事务，未处理批次由下次触发继续。
 */
import { type ScheduledTask } from 'cloudbaseone/runtime/core'
import { getJobsConfig } from '../lib/config'
import { callRpcObject } from '../lib/db'
import { isDailyTaskDue } from '../lib/schedule-rules'

/** 点数过期任务：最小间隔 1 分钟，shouldRun 收敛到每日一次 */
export const pointExpireTask: ScheduledTask = {
    name: 'pointExpire',
    intervalMs: 60_000,
    shouldRun: (scheduledAt: number): boolean => isDailyTaskDue(scheduledAt),
    run: async (context): Promise<void> => {
        await callRpcObject('cb_jobs_credit_expire', {
            p_limit: getJobsConfig().batchSize,
            p_now: new Date(context.scheduledAt).toISOString(),
        })
    },
}
