/**
 * monthlySettle 任务：每月 1 日 00:05 UTC 后执行上一个月度结算，按 (child, month) 幂等 upsert。
 * 复用约定：窗口判定与月份计算复用 lib/schedule-rules，数据访问复用 lib/db 的参数化 RPC。
 * 关键约束：shouldRun 只在月初窗口命中；目标月份为「上一个月」，重复触发由唯一键保证不重复；
 * 单次执行异常由调度器归一为失败摘要，本任务不吞异常。
 */
import { type ScheduledTask } from 'cloudbaseone/runtime/core'
import { callRpcObject } from '../lib/db'
import { isMonthlySettleDue, previousMonthKey } from '../lib/schedule-rules'

/** 月结任务：最小间隔 1 分钟，由 shouldRun 收敛到每月一次 */
export const monthlySettleTask: ScheduledTask = {
    name: 'monthlySettle',
    intervalMs: 60_000,
    shouldRun: (scheduledAt: number): boolean => isMonthlySettleDue(scheduledAt),
    run: async (context): Promise<void> => {
        await callRpcObject('cb_jobs_month_settle', { p_month: previousMonthKey(context.scheduledAt) })
    },
}
