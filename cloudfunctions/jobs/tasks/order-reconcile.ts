/**
 * orderReconcile 任务：扫描超时未支付的订单并关单，为后续平台查单补单预留账务骨架。
 * 复用约定：窗口判定复用 lib/schedule-rules 的 isReconcileDue，批量大小来自 lib/config，数据访问走 lib/db 的 RPC。
 * 关键约束：只做不依赖平台凭据的关单动作（超时 created → closed），真实平台查单待虚拟支付开通后接入；
 * 单次限量避免长事务，SQL 端条件更新保证重复执行不产生额外副作用。
 */
import { type ScheduledTask } from 'cloudbaseone/runtime/core'
import { getJobsConfig } from '../lib/config'
import { callRpcObject } from '../lib/db'
import { isReconcileDue } from '../lib/schedule-rules'

/** 订单超时阈值：10 分钟未支付视为关闭 */
const ORDER_TIMEOUT_MS = 10 * 60 * 1000

/** 查单补单任务：最小间隔 1 分钟，shouldRun 收敛到每 5 分钟一次 */
export const orderReconcileTask: ScheduledTask = {
    name: 'orderReconcile',
    intervalMs: 60_000,
    shouldRun: (scheduledAt: number): boolean => isReconcileDue(scheduledAt),
    run: async (context): Promise<void> => {
        const before = new Date(context.scheduledAt - ORDER_TIMEOUT_MS).toISOString()
        await callRpcObject('cb_order_expire_stale', {
            p_before: before,
            p_limit: getJobsConfig().batchSize,
        })
    },
}
