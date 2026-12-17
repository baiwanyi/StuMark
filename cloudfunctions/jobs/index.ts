/**
 * 定时任务云函数 jobs：唯一定时入口，由 PostgreSQL pg_cron 经 tencentdb_scf 调用 /v1/functions/jobs 触发。
 * 复用约定：事件归一、时间片认领与执行摘要由 lib/scheduler 封装，入口只做异常兜底与结果返回。
 * 关键约束：不声明定时触发器；入口不读取环境变量、不直接访问数据库；非法事件返回错误摘要而不抛到平台。
 */
import { type SchedulerSummary } from 'cloudbaseone/runtime/core'
import { handleTimerEvent } from './lib/scheduler'

/** 入口返回：成功为调度摘要，异常为错误摘要 */
type JobsResult = SchedulerSummary | { readonly ok: false; readonly error: string }

/** 云函数入口：归一 Timer 事件并分发任务，异常转为可观测错误摘要 */
export const main = async (event: unknown): Promise<JobsResult> => {
    try {
        return await handleTimerEvent(event)
    } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : '定时任务处理失败' }
    }
}
