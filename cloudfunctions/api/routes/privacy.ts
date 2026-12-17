/**
 * privacy 域路由：数据导出、同意查询/撤回、业务数据删除与账号注销，均为 Bearer 鉴权端点。
 * 复用约定：守卫复用 middleware/auth，服务委托 services/privacy，响应经 lib/response 组装；
 * 字段逐项白名单读取，未知字段不透传。
 * 关键约束：删除与注销为不可逆操作，由服务层做角色校验与家庭隔离；
 * 路由只负责收窄入参，不在 URL 或请求体中接收目标家庭 ID。
 */
import { type RouteDefinition } from 'cloudbaseone/runtime/core'
import { type ApiPayload, type ApiScope, okResult, readBody, requireIdentity } from '../lib/response'
import { createAuthGuards } from '../middleware/auth'
import { closeAccount, deleteData, exportData, listConsents, withdrawConsent } from '../services/privacy'

/** 导出本家庭全量数据 */
const exportRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/privacy/export',
    guards: createAuthGuards('privacy/export', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        return okResult(ctx.scope, await exportData(requireIdentity(ctx.scope)))
    },
}

/** 查询同意状态 */
const consentsRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/privacy/consents',
    guards: createAuthGuards('privacy/consents', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        return okResult(ctx.scope, await listConsents(requireIdentity(ctx.scope)))
    },
}

/** 撤回同意 */
const withdrawRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/privacy/consent-withdraw',
    guards: createAuthGuards('privacy/consent-withdraw', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        return okResult(ctx.scope, await withdrawConsent(
            requireIdentity(ctx.scope), body['consentType'], body['policyVersion'],
        ))
    },
}

/** 批量删除业务数据 */
const deleteRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/privacy/data-delete',
    guards: createAuthGuards('privacy/data-delete', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        return okResult(ctx.scope, await deleteData(requireIdentity(ctx.scope)))
    },
}

/** 注销账号 */
const closeRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/privacy/account-close',
    guards: createAuthGuards('privacy/account-close', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        return okResult(ctx.scope, await closeAccount(requireIdentity(ctx.scope)))
    },
}

export const privacyRoutes: readonly RouteDefinition<ApiScope, ApiPayload>[] = [
    exportRoute,
    consentsRoute,
    withdrawRoute,
    deleteRoute,
    closeRoute,
]
