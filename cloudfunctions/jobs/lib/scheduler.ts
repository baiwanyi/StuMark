/**
 * jobs 调度骨架：封装定时事件归一、任务锁与执行摘要，暴露可复用的调度处理器。
 * 复用约定：复用运行时 createScheduler 的时间窗口/锁/失败隔离能力；内存锁仅用于 Gate 0 骨架验证，
 * S1 接入 PG 后替换为经 app.rdb() 的持久化任务锁存储。
 * 关键约束：任务名与时间片主键仅含字母数字下划线连字符；任务必须幂等，单任务失败不得中断同批其他任务。
 */
import {
    createScheduler,
    type ScheduledTask,
    type SchedulerSummary,
    type TaskLockStore,
} from 'cloudbaseone/runtime/core'

/** 骨架心跳任务：确认调度链路可执行，S1 替换为 monthlySettle 等真实任务 */
const heartbeatTask: ScheduledTask = {
    name: 'heartbeat',
    intervalMs: 60_000,
    run: (): Promise<void> => Promise.resolve(),
}

/** 内存任务锁：仅用于骨架与本地调试，函数实例重启后失效；S1 接入 PG 分布式锁 */
function createMemoryTaskLockStore(): TaskLockStore {
    const locks = new Map<string, { readonly owner: string; readonly expiresAt: number }>()
    return {
        tryAcquire: (id: string, owner: string, expiresAt: number): Promise<boolean> => {
            const current = locks.get(id)
            if (current !== undefined && current.expiresAt > Date.now()) {
                return Promise.resolve(false)
            }
            locks.set(id, { owner, expiresAt })
            return Promise.resolve(true)
        },
        release: (id: string, owner: string): Promise<boolean> => {
            const current = locks.get(id)
            if (current === undefined || current.owner !== owner) {
                return Promise.resolve(false)
            }
            locks.delete(id)
            return Promise.resolve(true)
        },
    }
}

/** 模块级调度器：实例复用时保留内存锁状态；S1 改为每实例创建并注入 PG 存储 */
const scheduler = createScheduler({ tasks: [heartbeatTask], lockStore: createMemoryTaskLockStore() })

/** 处理一次定时触发并返回执行摘要 */
export function handleTimerEvent(event: unknown): Promise<SchedulerSummary> {
    return scheduler.handleTimer(event)
}
