/**
 * api 请求作用域与响应组装：统一 ApiScope、单调时钟、六字段包络与 ApiError 归一。
 * 复用约定：作用域基础字段来自 middleware 的 createBaseScope，包络经 shared/envelope 构造，
 * 错误归一走 lib/errors 的 ApiError 码表；各路由 handler 只用本模块的 ok/fail 构造返回值。
 * 关键约束：所有分支的 requestId/action 取自作用域；meta 耗时取单调时钟不受系统回拨影响；
 * 兜底包络固定 INTERNAL_ERROR，不回显内部细节；本模块不读配置、不访问数据库。
 */
import { type ApiErrorCode } from '@shared-types/api'
import { createBaseScope, type DispatchResult, type RequestScopeBase, type ScopeSeed } from 'cloudbaseone/runtime/middleware'
import { okEnvelope, failEnvelope, type Envelope, type EnvelopeMeta } from 'cloudbaseone/runtime/shared/envelope'
import { type NormalizedFailure } from 'cloudbaseone/runtime/shared/error-normalizer'
import { ApiError, internalFailure, isApiError, normalizeApiError } from './errors'
import { type IdentityScope } from './scope'

/** 业务作用域：基础字段 + 单调时钟 + 动作名 + 鉴权身份 + 微信调用上下文 */
export interface ApiScope extends RequestScopeBase {
    /** 单调时钟起点，用于计算耗时 */
    readonly startMono: number
    /** 当前动作名（domain/action），方法校验失败时为初值 */
    action: string
    /** 鉴权守卫回填的身份范围；bootstrap 等免鉴权路由为 null */
    identity: IdentityScope | null
    /** 平台传入的运行时上下文，用于读取 OPENID */
    readonly runtimeContext: unknown
}

/** 响应载荷：六字段包络，错误码走业务错误码联合 */
export type ApiPayload = Envelope<unknown, ApiErrorCode>

/** 创建作用域：公共字段委托中间件，业务字段给确定性初值 */
export function createApiScope(seed: ScopeSeed, runtimeContext?: unknown): ApiScope {
    return {
        ...createBaseScope(seed),
        startMono: performance.now(),
        action: '',
        identity: null,
        runtimeContext,
    }
}

/** 组装 meta：耗时取单调时钟 */
export function buildMeta(scope: ApiScope): EnvelopeMeta {
    return { attempts: 0, durationMs: performance.now() - scope.startMono }
}

/** 组装成功响应 */
export function okResult<TData>(scope: ApiScope, data: TData): DispatchResult<ApiPayload> {
    return {
        status: 200,
        payload: okEnvelope<TData, ApiErrorCode>(scope.requestId, data, buildMeta(scope), scope.action),
    }
}

/** 组装显式业务失败响应 */
export function failResult(
    scope: ApiScope,
    status: number,
    code: ApiErrorCode,
    message: string,
): DispatchResult<ApiPayload> {
    return {
        status,
        payload: failEnvelope<unknown, ApiErrorCode>(scope.requestId, scope.action, {
            code,
            errcode: null,
            message,
            retryable: false,
        }, buildMeta(scope)),
    }
}

/** 异常归一：ApiError 保留码与状态，其余归为 INTERNAL_ERROR 兜底包络 */
export function normalizeApiFailure(error: unknown, scope: ApiScope): NormalizedFailure<ApiPayload> {
    if (isApiError(error)) {
        const { status, payload } = normalizeApiError<unknown>(error, scope.requestId, scope.action, buildMeta(scope))
        return { status, payload }
    }
    return { status: 500, payload: internalFailure<unknown>(scope.requestId, buildMeta(scope), scope.action) }
}

/** 读取已鉴权身份：守卫后置存在，缺失说明路由接线错误 */
export function requireIdentity(scope: ApiScope): IdentityScope {
    const identity = scope.identity
    if (identity === null) {
        throw new ApiError('FORBIDDEN', '登录状态无效')
    }
    return identity
}

/** 解析 JSON 请求体对象：空体返回空对象，非法抛 VALIDATION_FAILED */
export function readBody(ctx: { readonly request: { readonly rawBody: string } }): Record<string, unknown> {
    const raw = ctx.request.rawBody
    if (raw.trim().length === 0) return {}
    try {
        const parsed: unknown = JSON.parse(raw)
        if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
            return parsed as Record<string, unknown>
        }
    } catch {
        // 下方统一抛业务校验错误，不回显解析细节
    }
    throw new ApiError('VALIDATION_FAILED', '请求体必须是 JSON 对象')
}
