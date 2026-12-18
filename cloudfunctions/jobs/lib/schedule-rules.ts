/**
 * jobs 调度纯规则：三个 MVP 任务的时间窗口判定，全部为无副函数的 UTC 时间计算。
 * 复用约定：月份键与月初时间复用 @shared-utils/date，判定函数供 tasks 声明 shouldRun 并单独单测。
 * 关键约束：全部按 UTC 判定，避免时区差异导致月结跨日重复或漏跑；边界（月初 00:05、每日 03:00）用「大于等于」语义。
 */
import { startOfUtcMonth, toMonthKey } from '@shared-utils/date'

/** 每日任务的执行小时（UTC） */
const DAILY_HOUR_UTC = 3
/** 月结额外偏移分钟：每月 1 日 00:05 之后执行 */
const MONTH_SETTLE_MINUTE = 5

/** 判断某时刻是否已过本月月结窗口（每月 1 日 00:05 UTC 起） */
export function isMonthlySettleDue(scheduledAt: number): boolean {
    const date = new Date(scheduledAt)
    const isFirstDay = date.getUTCDate() === 1
    const isAfterWindow = date.getUTCHours() > 0
        || (date.getUTCHours() === 0 && date.getUTCMinutes() >= MONTH_SETTLE_MINUTE)
    return isFirstDay && isAfterWindow
}

/** 判断某时刻是否已过每日任务窗口（每日 03:00 UTC 起） */
export function isDailyTaskDue(scheduledAt: number): boolean {
    return new Date(scheduledAt).getUTCHours() >= DAILY_HOUR_UTC
}

/** 判断某时刻是否命中查单补单窗口（每 intervalMinutes 分钟一次，UTC 分钟取模） */
export function isReconcileDue(scheduledAt: number, intervalMinutes = 5): boolean {
    const step = Math.max(1, Math.floor(intervalMinutes))
    return new Date(scheduledAt).getUTCMinutes() % step === 0
}

/** 计算某时刻应处理的目标月份键：月结处理「上一个月」 */
export function previousMonthKey(scheduledAt: number): string {
    const monthStart = startOfUtcMonth(scheduledAt)
    return toMonthKey(monthStart - 1)
}

/** 计算某时刻的当月月份键 */
export function currentMonthKey(scheduledAt: number): string {
    return toMonthKey(scheduledAt)
}
