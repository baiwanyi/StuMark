/**
 * point 域路由：积分流水分页与月度汇总查询，均为 Bearer 鉴权的只读端点。
 * 复用约定：守卫复用 middleware/auth，服务委托 services/point，响应经 lib/response 组装。
 * 关键约束：分页与月份参数在 handler 白名单读取后交给服务层校验；目标孩子由 actAs 决定，不接受客户端自报。
 */
import { type RouteDefinition } from 'cloudbaseone/runtime/core'
import { type ApiPayload, type ApiScope, okResult, readBody, requireIdentity } from '../lib/response'
import { createAuthGuards } from '../middleware/auth'
import { getMonthSummary, listPoints, normalizePaging } from '../services/point'

/** 积分流水分页查询 */
const listRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/point/list',
    guards: createAuthGuards('point/list', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const paging = normalizePaging(body['limit'], body['offset'])
        const childId = body['childId']
        const result = await listPoints(requireIdentity(ctx.scope), paging, typeof childId === 'number' ? childId : undefined)
        return okResult(ctx.scope, result)
    },
}

/** 月度汇总查询：月份缺省取当前 UTC 月 */
const summaryRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/point/summary',
    guards: createAuthGuards('point/summary', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const childId = body['childId']
        const result = await getMonthSummary(
            requireIdentity(ctx.scope),
            body['month'],
            typeof childId === 'number' ? childId : undefined,
        )
        return okResult(ctx.scope, result)
    },
}

export const pointRoutes: readonly RouteDefinition<ApiScope, ApiPayload>[] = [listRoute, summaryRoute]
