/**
 * billing 域路由：套餐、积分包、订单与订阅查询，均为 Bearer 鉴权的只读端点。
 * 复用约定：守卫复用 middleware/auth，服务委托 services/billing，响应经 lib/response 组装；
 * 字段逐项白名单读取，未知字段不透传。
 * 关键约束：不含下单/支付/退款端点（依赖平台凭据与验签）；分页参数在 handler 收窄后交给服务。
 */
import { type RouteDefinition } from 'cloudbaseone/runtime/core'
import { type ApiPayload, type ApiScope, okResult, readBody, requireIdentity } from '../lib/response'
import { createAuthGuards } from '../middleware/auth'
import { getSubscription, listOrders, listPacks, listPlans } from '../services/billing'

/** 生效套餐 */
const plansRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/billing/plans',
    guards: createAuthGuards('billing/plans', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        return okResult(ctx.scope, await listPlans(requireIdentity(ctx.scope)))
    },
}

/** 生效积分包 */
const packsRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/billing/packs',
    guards: createAuthGuards('billing/packs', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        return okResult(ctx.scope, await listPacks(requireIdentity(ctx.scope)))
    },
}

/** 订单列表 */
const ordersRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/billing/orders',
    guards: createAuthGuards('billing/orders', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const result = await listOrders(
            requireIdentity(ctx.scope), body['status'], body['limit'], body['offset'],
        )
        return okResult(ctx.scope, result)
    },
}

/** 当前订阅 */
const subscriptionRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/billing/subscription',
    guards: createAuthGuards('billing/subscription', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        return okResult(ctx.scope, await getSubscription(requireIdentity(ctx.scope)))
    },
}

export const billingRoutes: readonly RouteDefinition<ApiScope, ApiPayload>[] = [
    plansRoute,
    packsRoute,
    ordersRoute,
    subscriptionRoute,
]
