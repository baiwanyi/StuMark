/**
 * 业务云函数 api：唯一 HTTP 出口，统一前缀 /api，承载全部业务路由与支付回调。
 * 复用约定：HTTP 编排走 cloudbaseone/runtime 的 defineFunction 与中间件；共享类型/工具走 @shared-types 与 @shared-utils；
 * 小程序 callFunction 入参经 lib/entry 归一为伪 HTTP 事件，与网关 /api/* 共用同一路由表。
 * 关键约束：入口不直接读取 process.env；响应必须走六字段包络；错误归一不回显堆栈或上游原文。
 */
import { type ApiErrorCode } from '@shared-types/api'
import { toIsoString } from '@shared-utils/date'
import { defineFunction, type PipelineContext, type RouteMiss } from 'cloudbaseone/runtime/core'
import {
    createBaseScope,
    createRequestId,
    DEFAULT_SECURITY_HEADERS,
    type DispatchResult,
    type HttpResponse,
    type RequestScopeBase,
    type ScopeSeed,
    sanitizeText,
} from 'cloudbaseone/runtime/middleware'
import { type Envelope, type EnvelopeMeta, failEnvelope, internalEnvelope, okEnvelope } from 'cloudbaseone/runtime/shared/envelope'
import { createEnvelopeNormalizer, type NormalizedFailure } from 'cloudbaseone/runtime/shared/error-normalizer'
import { createConsoleRequestLogger } from 'cloudbaseone/runtime/shared/request-log'
import { normalizeApiEvent } from './lib/entry'

/** 连通性检查数据：Gate 0 骨架路由使用，S1 起按业务域扩展 */
interface ApiPingData {
    readonly pong: true
    readonly serverTime: number
    readonly serverTimeIso: string
}

/** 响应载荷：六字段包络，错误码统一走业务错误码联合 */
type ApiPayload = Envelope<ApiPingData | null, ApiErrorCode>

/** 业务作用域：公共字段由入口工厂回填，额外记录单调时钟起点 */
interface ApiScope extends RequestScopeBase {
    readonly startMono: number
}

/** 请求日志记录器：结构化单行输出 */
const logRequest = createConsoleRequestLogger('api')

/** 创建作用域：复用框架基础作用域并注入单调时钟起点 */
function createApiScope(seed: ScopeSeed): ApiScope {
    return { ...createBaseScope(seed), startMono: performance.now() }
}

/** 组装 meta：连通性接口不重试，只报耗时 */
function buildMeta(scope: ApiScope): EnvelopeMeta {
    return { attempts: 0, durationMs: performance.now() - scope.startMono }
}

/** 组装连通性数据 */
function buildPingData(): ApiPingData {
    const now = Date.now()
    return { pong: true, serverTime: now, serverTimeIso: toIsoString(now) }
}

/** 组装路由失败：404 与 405 共用，错误码由调用方指定 */
function routeFailure(
    scope: ApiScope,
    code: 'NOT_FOUND' | 'METHOD_NOT_ALLOWED',
    message: string,
): DispatchResult<ApiPayload> {
    return {
        status: code === 'NOT_FOUND' ? 404 : 405,
        payload: failEnvelope<ApiPingData, ApiErrorCode>(
            scope.requestId,
            null,
            { code, errcode: null, message, retryable: false },
            buildMeta(scope),
        ),
    }
}

/** 错误归一：无业务错误类型时全部走 500 兜底，不回显内部细节 */
function buildInternalFailure(error: unknown, scope: ApiScope): NormalizedFailure<ApiPayload> {
    void error
    return { status: 500, payload: internalEnvelope<ApiPingData>(scope.requestId, '服务异常', buildMeta(scope)) }
}

/** 错误归一器：S1 接入业务错误类型后在 mapError 中映射状态码 */
const normalizeError = createEnvelopeNormalizer<ApiPayload, ApiScope>({
    mapError: (error, scope): NormalizedFailure<ApiPayload> => buildInternalFailure(error, scope),
    fallback: (error, scope): NormalizedFailure<ApiPayload> => buildInternalFailure(error, scope),
})

/** 统一 HTTP 入口：路由表 + 包络 + 错误归一 + 请求日志 */
const handleApi = defineFunction<ApiScope, ApiPayload>({
    pathPrefix: '/api',
    createScope: createApiScope,
    createRequestId,
    securityHeaders: DEFAULT_SECURITY_HEADERS,
    routes: [
        {
            method: 'GET',
            path: '/ping',
            handler: (ctx): DispatchResult<ApiPayload> => ({
                status: 200,
                payload: okEnvelope<ApiPingData, ApiErrorCode>(ctx.scope.requestId, buildPingData(), buildMeta(ctx.scope)),
            }),
        },
    ],
    onMiss: (ctx: PipelineContext<ApiScope>, miss: RouteMiss): DispatchResult<ApiPayload> =>
        miss.status === 404
            ? routeFailure(ctx.scope, 'NOT_FOUND', '路径不存在')
            : routeFailure(ctx.scope, 'METHOD_NOT_ALLOWED', `该路径只接受 ${miss.allowed.join('、')}`),
    normalizeError,
    onCompleted: ({ scope, result, method, path }): void => {
        logRequest({
            requestId: scope.requestId,
            status: result.status,
            ok: result.payload.ok,
            durationMs: performance.now() - scope.startMono,
            errorCode: result.payload.error?.code ?? null,
            clientIp: scope.clientIp,
            clientId: null,
            action: 'api.router',
            method,
            path: sanitizeText(path, 200),
            bodyBytes: scope.bodyBytes,
        })
    },
})

/** 云函数入口：先归一 callFunction 入参，再交给统一 HTTP 入口处理 */
export const main = (event: unknown, runtimeContext?: unknown): Promise<HttpResponse> =>
    handleApi(normalizeApiEvent(event), runtimeContext)
