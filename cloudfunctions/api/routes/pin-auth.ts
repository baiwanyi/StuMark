/**
 * 孩子端 PIN 登录路由：家庭码解析与 PIN 登录，均为免鉴权的 POST 端点。
 * 复用约定：方法守卫复用 middleware/auth，业务委托 services/pin-auth，响应经 lib/response 组装；
 * 字段逐项白名单读取，未知字段不透传。
 * 关键约束：家庭码与 PIN 均不在 URL 中传递；服务端做家庭码归属、限流与锁定校验；
 * 孩子身份由服务端从家庭码+孩子档案裁决，不信任客户端自报家庭。
 */
import { type RouteDefinition } from 'cloudbaseone/runtime/core'
import { type ApiPayload, type ApiScope, okResult, readBody } from '../lib/response'
import { createMethodGuard } from '../middleware/auth'
import { loginByPin, resolveChildren } from '../services/pin-auth'

/** 家庭码解析孩子列表 */
const resolveRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/auth/resolve-children',
    guards: [createMethodGuard('auth/resolve-children', ['POST'])],
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        return okResult(ctx.scope, await resolveChildren(body['familyCode']))
    },
}

/** PIN 登录 */
const loginRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/auth/login-by-pin',
    guards: [createMethodGuard('auth/login-by-pin', ['POST'])],
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        return okResult(ctx.scope, await loginByPin(
            body['familyCode'], body['childProfileId'], body['pin'],
        ))
    },
}

export const pinAuthRoutes: readonly RouteDefinition<ApiScope, ApiPayload>[] = [
    resolveRoute,
    loginRoute,
]
