/**
 * 跨端日期工具：UTC ISO 时间格式化与月份键计算，供云函数与小程序共用。
 * 复用约定：纯函数、无副作用、不依赖运行环境时区；入参为毫秒时间戳。
 * 关键约束：月份键统一按 UTC 生成，避免服务端与客户端时区差异导致口径不一致。
 */

/** 毫秒时间戳转 UTC ISO 字符串 */
export function toIsoString(timestampMs: number): string {
    return new Date(timestampMs).toISOString()
}

/** 生成 UTC 月份键（YYYY-MM） */
export function toMonthKey(timestampMs: number): string {
    const date = new Date(timestampMs)
    const month = String(date.getUTCMonth() + 1).padStart(2, '0')
    return `${String(date.getUTCFullYear())}-${month}`
}

/** 取 UTC 月份起点毫秒时间戳 */
export function startOfUtcMonth(timestampMs: number): number {
    const date = new Date(timestampMs)
    return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1)
}
