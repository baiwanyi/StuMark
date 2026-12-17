/**
 * 云函数调用适配器：统一封装 wx.cloud.callFunction，禁止页面直接调用云函数或发 HTTP 请求。
 * 复用约定：以伪 HTTP 事件 POST 到 api 云函数 `/api/<domain>/<action>`，解析框架六字段包络；
 * requestId、超时、错误码与类型统一在本层处理，页面只接收业务数据或 ApiClientError；
 * 共享类型与工具来自同步生成的 shared 目录（源：根 packages/shared-types、shared-utils）。
 * 关键约束：超时与网络异常统一转为中文错误；响应形态异常抛 API_RESPONSE_INVALID；不输出内部堆栈。
 */
import { type ApiEnvelope, type ApiErrorCode } from '../shared/types/api'
import { API_PREFIX, type RouteDomain } from '../shared/types/constants'
import { isNonEmptyString } from '../shared/utils/format'
import { getSession, setSession } from '../store/session'
import { API_FUNCTION_NAME, API_TIMEOUT_MS } from '../utils/config'
import { createRequestId } from '../utils/request-id'

/** 客户端侧扩展错误码：业务错误码之外的传输/解析错误 */
export type ApiClientErrorCode = ApiErrorCode | 'TIMEOUT' | 'NETWORK' | 'API_RESPONSE_INVALID'

/** 客户端统一错误：message 可直接展示给用户 */
export class ApiClientError extends Error {
    readonly code: ApiClientErrorCode
    readonly requestId: string

    constructor(code: ApiClientErrorCode, message: string, requestId: string) {
        super(message)
        this.name = 'ApiClientError'
        this.code = code
        this.requestId = requestId
    }
}

/** 伪 HTTP 事件（与 api 云函数入口约定一致） */
type ApiRequestEvent = {
    readonly httpMethod: 'POST'
    readonly path: string
    readonly headers: Record<string, string>
    readonly body: string
}

/** 判断普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 判断是否为 HttpResponse 形态（{ statusCode, body, ... }） */
function isHttpResponseLike(value: Record<string, unknown>): value is Record<string, unknown> & { statusCode: number; body: string } {
    return typeof value['statusCode'] === 'number' && typeof value['body'] === 'string'
}

/** 判断是否为六字段包络 */
function isEnvelope(value: unknown): value is ApiEnvelope<unknown> {
    if (!isRecord(value)) {
        return false
    }
    if (typeof value['ok'] !== 'boolean' || typeof value['requestId'] !== 'string') {
        return false
    }
    return value['error'] === null || isRecord(value['error'])
}

/** 解析 HttpResponse 或平台直返对象为响应包络 */
function parseEnvelope(result: unknown, requestId: string): ApiEnvelope<unknown> {
    if (isRecord(result) && isHttpResponseLike(result)) {
        try {
            const parsed: unknown = JSON.parse(result.body)
            if (isEnvelope(parsed)) {
                return parsed
            }
        } catch {
            // 交给下方统一抛出响应格式异常
        }
        throw new ApiClientError('API_RESPONSE_INVALID', '响应格式异常', requestId)
    }
    if (isEnvelope(result)) {
        return result
    }
    throw new ApiClientError('API_RESPONSE_INVALID', '响应格式异常', requestId)
}

/** 调用云函数并附加超时保护 */
async function invokeCloudFunction(event: ApiRequestEvent, requestId: string): Promise<unknown> {
    let timerId: ReturnType<typeof setTimeout> | undefined
    const timeoutPromise = new Promise<never>((resolve, reject): void => {
        void resolve
        timerId = setTimeout((): void => {
            reject(new ApiClientError('TIMEOUT', '请求超时，请稍后重试', requestId))
        }, API_TIMEOUT_MS)
    })
    try {
        const callPromise = wx.cloud.callFunction({ name: API_FUNCTION_NAME, data: event })
        const callResult: unknown = await Promise.race([callPromise, timeoutPromise])
        if (!isRecord(callResult)) {
            throw new ApiClientError('API_RESPONSE_INVALID', '响应格式异常', requestId)
        }
        return callResult['result']
    } catch (error) {
        if (error instanceof ApiClientError) {
            throw error
        }
        throw new ApiClientError('NETWORK', '网络异常，请稍后重试', requestId)
    } finally {
        if (timerId !== undefined) {
            clearTimeout(timerId)
        }
    }
}

/** 调用业务 api 云函数：返回包络中的 data，业务失败或传输失败抛 ApiClientError */
export async function callApi<TData = unknown>(
    domain: RouteDomain,
    action: string,
    payload?: unknown,
    options?: { readonly skipActAs?: boolean },
): Promise<TData> {
    const requestId = createRequestId()
    const session = getSession()
    const headers: Record<string, string> = {
        'content-type': 'application/json',
        'x-request-id': requestId,
    }
    if (session.accessToken !== null) {
        headers['authorization'] = `Bearer ${session.accessToken}`
    }
    if (options?.skipActAs !== true && session.actAsTicket !== null) {
        headers['x-act-as-ticket'] = session.actAsTicket
    }
    const event: ApiRequestEvent = {
        httpMethod: 'POST',
        path: `${API_PREFIX}/${domain}/${action}`,
        headers,
        body: JSON.stringify(payload === undefined ? null : payload),
    }
    const result: unknown = await invokeCloudFunction(event, requestId)
    const envelope = parseEnvelope(result, requestId)
    if (!envelope.ok || envelope.error !== null) {
        const errorCode: ApiErrorCode = envelope.error === null ? 'INTERNAL_ERROR' : envelope.error.code
        if (errorCode === 'ACT_AS_REQUIRED') {
            setSession({ actAsTicket: null, actAsExpired: true })
        }
        const message =
            envelope.error !== null && isNonEmptyString(envelope.error.message)
                ? envelope.error.message
                : '请求失败，请稍后重试'
        throw new ApiClientError(errorCode, message, requestId)
    }
    return envelope.data as TData
}
