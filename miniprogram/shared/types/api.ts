/**
 * 跨端 API 契约：六字段响应包络与业务错误码类型，供小程序解析响应与云函数构造错误载荷共用。
 * 复用约定：包络结构以云函数运行时 Envelope 为准，小程序按同一形状消费；错误码来自业务错误字典。
 * 关键约束：错误消息使用中文且不回显堆栈/上游原文；新增错误码必须同步服务端映射与前端处理。
 */

/** 业务错误码清单：框架级与规划中的业务错误码统一收口 */
export const API_ERROR_CODES = [
    'NEED_BOOTSTRAP',
    'ACT_AS_REQUIRED',
    'QUOTA_EXCEEDED',
    'TASK_RUNNING',
    'CONTENT_REJECTED',
    'NOT_FOUND',
    'METHOD_NOT_ALLOWED',
    'FORBIDDEN',
    'VALIDATION_FAILED',
    'PIN_LOCKED',
    'RATE_LIMITED',
    'INTERNAL_ERROR',
] as const

/** 业务错误码类型 */
export type ApiErrorCode = (typeof API_ERROR_CODES)[number]

/** 响应包络错误载荷 */
export interface ApiEnvelopeError {
    readonly code: ApiErrorCode
    readonly errcode: number | null
    readonly message: string
    readonly retryable: boolean
}

/** 响应元信息 */
export interface ApiEnvelopeMeta {
    readonly attempts: number
    readonly durationMs: number
}

/** 小程序侧响应包络：与云函数六字段包络一致 */
export interface ApiEnvelope<TData> {
    readonly ok: boolean
    readonly requestId: string
    readonly action: string | null
    readonly data: TData | null
    readonly error: ApiEnvelopeError | null
    readonly meta: ApiEnvelopeMeta
}

/** 小程序调用 api 函数的入参（云函数入口适配层转换为伪 HTTP 事件） */
export interface ApiCallPayload {
    readonly domain: string
    readonly action: string
    readonly payload?: unknown
}
