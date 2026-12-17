/**
 * exchange 域路由：兑换记录查询（读）、兑换申请/撤销与预支申请（写），均为 Bearer 鉴权。
 * 复用约定：守卫复用 middleware/auth，服务委托 services/exchange，响应经 lib/response 组装。
 * 关键约束：写操作要求 requestId 幂等键；金额、类型与分期在服务层严格校验；
 * 兑换标识与请求标识在 handler 白名单读取，未知字段不透传。
 */
import { type RouteDefinition } from 'cloudbaseone/runtime/core'
import { type ApiPayload, type ApiScope, okResult, readBody, requireIdentity } from '../lib/response'
import { createAuthGuards } from '../middleware/auth'
import { createAdvance, createExchange, listExchanges, revokeExchange } from '../services/exchange'

/** 从请求体读取字符串 */
function readString(body: Record<string, unknown>, key: string): string {
    const value = body[key]
    return typeof value === 'string' ? value : ''
}

/** 兑换记录查询：Bearer 鉴权，读查询可按 childId 切换孩子 */
const listRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/exchange/list',
    guards: createAuthGuards('exchange/list', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const limit = typeof body['limit'] === 'number' ? body['limit'] : 20
        const offset = typeof body['offset'] === 'number' ? body['offset'] : 0
        const result = await listExchanges(
            requireIdentity(ctx.scope),
            Math.min(100, Math.max(1, limit)),
            Math.max(0, offset),
            body['childId'],
        )
        return okResult(ctx.scope, result)
    },
}

/** 兑换申请 */
const createRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/exchange/create',
    guards: createAuthGuards('exchange/create', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const cost = body['pointsCost']
        const result = await createExchange(requireIdentity(ctx.scope), {
            itemType: readString(body, 'itemType'),
            pointsCost: typeof cost === 'number' ? cost : 0,
            detail: readString(body, 'detail'),
            requestId: readString(body, 'requestId'),
        })
        return okResult(ctx.scope, result)
    },
}

/** 兑换撤销 */
const revokeRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/exchange/revoke',
    guards: createAuthGuards('exchange/revoke', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const exchangeId = body['exchangeId']
        const result = await revokeExchange(
            requireIdentity(ctx.scope),
            typeof exchangeId === 'number' ? exchangeId : 0,
            readString(body, 'requestId'),
        )
        return okResult(ctx.scope, result)
    },
}

/** 预支申请 */
const advanceRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/exchange/advance',
    guards: createAuthGuards('exchange/advance', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const amount = body['amount']
        const installments = body['installments']
        const result = await createAdvance(requireIdentity(ctx.scope), {
            amount: typeof amount === 'number' ? amount : 0,
            installments: typeof installments === 'number' ? installments : 0,
            reason: readString(body, 'reason'),
            requestId: readString(body, 'requestId'),
        })
        return okResult(ctx.scope, result)
    },
}

export const exchangeRoutes: readonly RouteDefinition<ApiScope, ApiPayload>[] = [
    listRoute,
    createRoute,
    revokeRoute,
    advanceRoute,
]
