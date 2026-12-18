/**
 * jobs 调度装配：组合周期性账务任务、AI 长任务 worker、订阅发放与订单查单任务，暴露统一定时事件处理器。
 * 复用约定：复用框架 createScheduler 的时间片/锁/失败隔离；任务锁经 createPgTaskLockStore 落到 PG KV，
 * 避免函数实例重启后内存锁失效导致重复执行。
 * 关键约束：任务名与时间片主键仅含字母数字下划线连字符；任务自身幂等，单任务失败隔离；
 * KV 端口惰性初始化，纯规则与任务声明不触发 SDK 加载。
 */
import { createScheduler, type SchedulerSummary, type TaskLockStore } from 'cloudbaseone/runtime/core'
import { getRpcClient } from './db'
import { aiTaskRecoverTask } from '../tasks/ai-task-recover'
import { aiTaskWorker } from '../tasks/ai-task-worker'
import { creditReconcileTask } from '../tasks/credit-reconcile'
import { monthlySettleTask } from '../tasks/monthly-settle'
import { orderReconcileTask } from '../tasks/order-reconcile'
import { pointExpireTask } from '../tasks/point-expire'
import { subscriptionGrantTask } from '../tasks/subscription-grant'

/** 基于 PostgREST RPC 的持久化任务锁：namespace 固定为 jobs 域，锁 ID 由框架按任务名+时间片派生 */
async function createJobTaskLockStore(): Promise<TaskLockStore> {
    const { createPgTaskLockStore, createPgRestKvStore } = await import('cloudbaseone/sdk/pg')
    const client = await getRpcClient()
    const kv = createPgRestKvStore({ rpc: client })
    return createPgTaskLockStore(kv, 'jobs')
}

/** 处理一次定时触发并返回执行摘要：锁存储惰性创建后交由框架调度 */
export async function handleTimerEvent(event: unknown): Promise<SchedulerSummary> {
    const lockStore = await createJobTaskLockStore()
    const scheduler = createScheduler({
        tasks: [
            monthlySettleTask, pointExpireTask, creditReconcileTask,
            aiTaskWorker, aiTaskRecoverTask, subscriptionGrantTask, orderReconcileTask,
        ],
        lockStore,
    })
    return scheduler.handleTimer(event)
}
