/**
 * api 业务错误类型与错误码映射：把领域异常收敛为可归一化的 ApiError，供入口 error-normalizer 使用。
 * 复用约定：错误码取自 @shared-types/api 的 ApiErrorCode，中文消息由业务抛出时给定，不回显堆栈或上游原文。
 * 关键约束：ApiError 只携带包络允许的四类信息（code/errcode/message/retryable）；
 * 非 ApiError 一律由入口兜底为 INTERNAL_ERROR，本模块不处理密钥、数据库细节或敏感字段。
 */
import { type ApiErrorCode } from '@shared-types/api'
import { failEnvelope, internalEnvelope, type Envelope, type EnvelopeMeta } from 'cloudbaseone/runtime/shared/envelope'

/** 错误码到 HTTP 状态与 errcode 的固定映射 */
const ERROR_STATUS: Readonly<Record<ApiErrorCode, { readonly status: number; readonly errcode: number }>> = {
    NEED_BOOTSTRAP: { status: 428, errcode: 42801 },
    ACT_AS_REQUIRED: { status: 428, errcode: 42802 },
    QUOTA_EXCEEDED: { status: 429, errcode: 42901 },
    TASK_RUNNING: { status: 409, errcode: 40901 },
    CONTENT_REJECTED: { status: 422, errcode: 42201 },
    NOT_FOUND: { status: 404, errcode: 40401 },
    METHOD_NOT_ALLOWED: { status: 405, errcode: 40501 },
    FORBIDDEN: { status: 403, errcode: 40301 },
    VALIDATION_FAILED: { status: 400, errcode: 40001 },
    PIN_LOCKED: { status: 423, errcode: 42301 },
    RATE_LIMITED: { status: 429, errcode: 42901 },
    INTERNAL_ERROR: { status: 500, errcode: 50001 },
}

/** 业务异常：仅描述可对外呈现的错误语义 */
export class ApiError extends Error {
    readonly code: ApiErrorCode
    readonly errcode: number
    readonly status: number
    readonly retryable: boolean

    constructor(code: ApiErrorCode, message: string, retryable = false) {
        super(message)
        this.name = 'ApiError'
        this.code = code
        this.errcode = ERROR_STATUS[code].errcode
        this.status = ERROR_STATUS[code].status
        this.retryable = retryable
    }
}

/** 判断未知异常是否为 ApiError */
export function isApiError(error: unknown): error is ApiError {
    return error instanceof ApiError
}

/** 把 ApiError 归一为状态码与六字段失败包络 */
export function normalizeApiError<TData>(
    error: ApiError,
    requestId: string,
    action: string | null,
    meta: EnvelopeMeta,
): { readonly status: number; readonly payload: Envelope<TData | null, ApiErrorCode> } {
    return {
        status: error.status,
        payload: failEnvelope<TData, ApiErrorCode>(requestId, action, {
            code: error.code,
            errcode: error.errcode,
            message: error.message,
            retryable: error.retryable,
        }, meta),
    }
}

/** 顶层异常兜底包络：固定 INTERNAL_ERROR，不携带内部细节 */
export function internalFailure<TData>(
    requestId: string,
    meta: EnvelopeMeta,
    action: string | null = null,
): Envelope<TData | null, 'INTERNAL_ERROR'> {
    return internalEnvelope<TData>(requestId, '服务异常', meta, action)
}
