/**
 * subscriptionGrant 任务：每日窗口内收敛到期订阅并按当期发放点数，靠 last_granted_period 幂等。
 * 复用约定：窗口判定与月份键复用 lib/schedule-rules，批量大小来自 lib/config，数据访问走 lib/db 的 RPC。
 * 关键约束：先 converged 到期订阅再发放，已过期订阅不再发放；发放经账本原子入账并建 90 天批次；
 * 同一周期重复触发由 last_granted_period 与账本幂等键双重保证不重复加账。
 */
import { type ScheduledTask } from 'cloudbaseone/runtime/core'
import { getJobsConfig } from '../lib/config'
import { callRpcObject } from '../lib/db'
import { currentMonthKey, isDailyTaskDue } from '../lib/schedule-rules'

/** 订阅发放任务：最小间隔 1 分钟，shouldRun 收敛到每日一次 */
export const subscriptionGrantTask: ScheduledTask = {
    name: 'subscriptionGrant',
    intervalMs: 60_000,
    shouldRun: (scheduledAt: number): boolean => isDailyTaskDue(scheduledAt),
    run: async (context): Promise<void> => {
        const now = new Date(context.scheduledAt).toISOString()
        await callRpcObject('cb_jobs_subscription_expire', { p_now: now })
        await callRpcObject('cb_jobs_subscription_grant', {
            p_period: currentMonthKey(context.scheduledAt),
            p_now: now,
            p_limit: getJobsConfig().batchSize,
        })
    },
}
