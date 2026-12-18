/**
 * admin 域路由：家长中心的审计、AI 用量、选项与孩子档案停启，均为 Bearer 鉴权的家长端点。
 * 复用约定：守卫复用 middleware/auth，服务委托 services/admin，响应经 lib/response 组装；
 * 字段逐项白名单读取，未知字段不透传。
 * 关键约束：所有端点在 handler 收窄参数后交给服务层做角色与归属校验；写入按家庭过滤并由 RPC 留痕。
 */
import { type RouteDefinition } from 'cloudbaseone/runtime/core'
import { type ApiPayload, type ApiScope, okResult, readBody, requireIdentity } from '../lib/response'
import { createAuthGuards } from '../middleware/auth'
import {
    children, listAiUsage, listAudit, listOptions, setChildStatus, updateOption,
} from '../services/admin'

/** 从请求体读取字符串 */
function readString(body: Record<string, unknown>, key: string): string {
    const value = body[key]
    return typeof value === 'string' ? value : ''
}

/** 从请求体读取数字 */
function readNumber(body: Record<string, unknown>, key: string): number {
    const value = body[key]
    return typeof value === 'number' ? value : 0
}

/** 审计日志列表 */
const auditRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/admin/audit',
    guards: createAuthGuards('admin/audit', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        return okResult(ctx.scope, await listAudit(requireIdentity(ctx.scope), body['limit'], body['offset']))
    },
}

/** AI 用量汇总 */
const usageRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/admin/ai-usage',
    guards: createAuthGuards('admin/ai-usage', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        return okResult(ctx.scope, await listAiUsage(requireIdentity(ctx.scope)))
    },
}

/** 家庭选项列表 */
const optionsRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/admin/options',
    guards: createAuthGuards('admin/options', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        return okResult(ctx.scope, await listOptions(requireIdentity(ctx.scope), body['category']))
    },
}

/** 家庭选项写入 */
const optionUpdateRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/admin/option-update',
    guards: createAuthGuards('admin/option-update', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const result = await updateOption(
            requireIdentity(ctx.scope),
            body['category'],
            body['key'],
            body['value'],
        )
        return okResult(ctx.scope, result)
    },
}

/** 孩子档案列表 */
const childrenRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/admin/children',
    guards: createAuthGuards('admin/children', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        return okResult(ctx.scope, await children(requireIdentity(ctx.scope)))
    },
}

/** 孩子档案停启 */
const childStatusRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/admin/child-status',
    guards: createAuthGuards('admin/child-status', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const result = await setChildStatus(
            requireIdentity(ctx.scope),
            readNumber(body, 'childId'),
            readString(body, 'status'),
        )
        return okResult(ctx.scope, result)
    },
}

export const adminRoutes: readonly RouteDefinition<ApiScope, ApiPayload>[] = [
    auditRoute,
    usageRoute,
    optionsRoute,
    optionUpdateRoute,
    childrenRoute,
    childStatusRoute,
]
