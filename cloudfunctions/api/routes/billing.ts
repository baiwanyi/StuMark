/**
 * billing 域路由：套餐/积分包/订单/订阅查询，道具模式下单与订单状态查询，均为 Bearer 鉴权。
 * 复用约定：守卫复用 middleware/auth，服务委托 services/billing，响应经 lib/response 组装；
 * 字段逐项白名单读取，未知字段不透传。
 * 关键约束：下单仅 owner（service 层校验）；分页参数在 handler 收窄后交给服务；
 * 支付回调 payNotify 因平台要求 XML 响应格式，待平台字段核定后单独接入，不在本路由表。
 */
import { type RouteDefinition } from 'cloudbaseone/runtime/core'
import { type ApiPayload, type ApiScope, okResult, readBody, requireIdentity } from '../lib/response'
import { createAuthGuards } from '../middleware/auth'
import { createOrder, getOrder, getSubscription, listOrders, listPacks, listPlans } from '../services/billing'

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

/** 道具模式下单：校验商品、生成订单、返回虚拟支付签名参数 */
const orderCreateRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/billing/order-create',
    guards: createAuthGuards('billing/order-create', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const orderType = body['orderType'] === 'topup' ? 'topup' : 'subscription'
        const result = await createOrder(
            requireIdentity(ctx.scope),
            orderType,
            typeof body['skuCode'] === 'string' ? body['skuCode'] : '',
            typeof body['loginCode'] === 'string' ? body['loginCode'] : '',
        )
        return okResult(ctx.scope, result)
    },
}

/** 订单状态查询：供前端轮询支付结果 */
const orderGetRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/billing/order-get',
    guards: createAuthGuards('billing/order-get', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const result = await getOrder(
            requireIdentity(ctx.scope),
            typeof body['orderNo'] === 'string' ? body['orderNo'] : '',
        )
        return okResult(ctx.scope, result)
    },
}

export const billingRoutes: readonly RouteDefinition<ApiScope, ApiPayload>[] = [
    plansRoute,
    packsRoute,
    ordersRoute,
    subscriptionRoute,
    orderCreateRoute,
    orderGetRoute,
]
