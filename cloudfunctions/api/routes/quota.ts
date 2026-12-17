/**
 * quota 域路由：点数余额、流水与生效价目查询，均为 Bearer 鉴权的只读端点。
 * 复用约定：守卫复用 middleware/auth，服务委托 services/quota，响应经 lib/response 组装。
 * 关键约束：余额主体为家庭而非孩子；分页参数在 handler 白名单读取；返回字段由服务层白名单收窄。
 */
import { type RouteDefinition } from 'cloudbaseone/runtime/core'
import { type ApiPayload, type ApiScope, okResult, readBody, requireIdentity } from '../lib/response'
import { createAuthGuards } from '../middleware/auth'
import { getBalance, listBatches, listLedger, listPrices } from '../services/quota'

/** 点数余额查询 */
const balanceRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/quota/balance',
    guards: createAuthGuards('quota/balance', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const result = await getBalance(requireIdentity(ctx.scope))
        return okResult(ctx.scope, result)
    },
}

/** 点数流水分页查询 */
const ledgerRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/quota/ledger',
    guards: createAuthGuards('quota/ledger', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const result = await listLedger(requireIdentity(ctx.scope), body['limit'], body['offset'])
        return okResult(ctx.scope, result)
    },
}

/** 批次构成查询 */
const batchesRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/quota/batches',
    guards: createAuthGuards('quota/batches', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const result = await listBatches(requireIdentity(ctx.scope))
        return okResult(ctx.scope, result)
    },
}

/** 生效价目查询 */
const pricesRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/quota/prices',
    guards: createAuthGuards('quota/prices', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const result = await listPrices(requireIdentity(ctx.scope))
        return okResult(ctx.scope, result)
    },
}

export const quotaRoutes: readonly RouteDefinition<ApiScope, ApiPayload>[] = [
    balanceRoute,
    ledgerRoute,
    batchesRoute,
    pricesRoute,
]
