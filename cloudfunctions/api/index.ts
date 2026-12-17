/**
 * 业务云函数 api：唯一 HTTP 出口，统一前缀 /api，承载全部业务路由。
 * 复用约定：路由编排走 cloudbaseone/runtime 的 defineFunction 与中间件；作用域、包络、错误归一与
 * 请求体解析复用 lib/response；callFunction 入参经 lib/entry 归一为伪 HTTP 事件，与网关共用同一路由表。
 * 关键约束：入口不直接读取环境变量或访问数据库；响应统一六字段包络；错误归一不回显堆栈或上游原文；
 * 连通性 /ping 免鉴权，业务路由的鉴权由各域守卫声明。
 */
import { defineFunction, type PipelineContext, type RouteDefinition, type RouteMiss } from 'cloudbaseone/runtime/core'
import { createRequestId, DEFAULT_SECURITY_HEADERS, type DispatchResult, type HttpResponse, sanitizeText } from 'cloudbaseone/runtime/middleware'
import { failEnvelope } from 'cloudbaseone/runtime/shared/envelope'
import { createEnvelopeNormalizer, type NormalizedFailure } from 'cloudbaseone/runtime/shared/error-normalizer'
import { createConsoleRequestLogger } from 'cloudbaseone/runtime/shared/request-log'
import { normalizeApiEvent } from './lib/entry'
import {
    type ApiPayload, type ApiScope, buildMeta, createApiScope, okResult, normalizeApiFailure,
} from './lib/response'
import { apiRoutes } from './routes'

/** 连通性检查数据：用于网关与云函数链路探测 */
interface PingData {
    readonly pong: true
    readonly serverTime: number
}

/** 连通性路由：免鉴权，供部署校验与链路探活 */
const pingRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: 'GET',
    path: '/ping',
    handler: (ctx): DispatchResult<ApiPayload> =>
        okResult(ctx.scope, { pong: true, serverTime: Date.now() } satisfies PingData),
}

/** 全部路由：连通性 + 业务域 */
const routes: readonly RouteDefinition<ApiScope, ApiPayload>[] = [pingRoute, ...apiRoutes]

/** 请求日志：结构化单行输出 */
const logRequest = createConsoleRequestLogger('api')

/** 路由未命中：404 与 405 共用，错误码由框架判定 */
function routeFailure(ctx: PipelineContext<ApiScope>, miss: RouteMiss): DispatchResult<ApiPayload> {
    const isNotFound = miss.status === 404
    const code = isNotFound ? 'NOT_FOUND' : 'METHOD_NOT_ALLOWED'
    const message = isNotFound ? '路径不存在' : `该路径只接受 ${miss.allowed.join('、')}`
    return {
        status: miss.status,
        payload: failEnvelope(ctx.scope.requestId, ctx.scope.action, {
            code,
            errcode: null,
            message,
            retryable: false,
        }, buildMeta(ctx.scope)),
    }
}

/** 错误归一：ApiError 保状态码与错误码，其余归为 INTERNAL_ERROR */
const normalizeError = createEnvelopeNormalizer<ApiPayload, ApiScope>({
    mapError: (error, scope): NormalizedFailure<ApiPayload> => normalizeApiFailure(error, scope),
    fallback: (error, scope): NormalizedFailure<ApiPayload> => normalizeApiFailure(error, scope),
})

/** 统一 HTTP 入口：路由表 + 包络 + 错误归一 + 请求日志 */
const handleApi = defineFunction<ApiScope, ApiPayload>({
    pathPrefix: '/api',
    createScope: createApiScope,
    createRequestId,
    securityHeaders: DEFAULT_SECURITY_HEADERS,
    routes,
    onMiss: (ctx, miss): DispatchResult<ApiPayload> => routeFailure(ctx, miss),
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
            action: scope.action === '' ? 'api.router' : scope.action,
            method,
            path: sanitizeText(path, 200),
            bodyBytes: scope.bodyBytes,
        })
    },
})

/** 云函数入口：先归一 callFunction 入参，再交给统一 HTTP 入口处理 */
export const main = (event: unknown, runtimeContext?: unknown): Promise<HttpResponse> =>
    handleApi(normalizeApiEvent(event), runtimeContext)
