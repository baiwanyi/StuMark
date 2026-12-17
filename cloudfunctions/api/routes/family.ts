/**
 * family 域路由：bootstrap（免鉴权）、孩子列表与添加。
 * 复用约定：路由声明复用 middleware/auth 的方法与鉴权守卫，业务编排委托 services/family，
 * 响应经 lib/response 的 okResult 构造六字段包络。
 * 关键约束：bootstrap 必须 POST 且不挂鉴权守卫，身份只从云上下文 OPENID 获取；
 * 其余路由走 Bearer 鉴权；请求体字段在 handler 内白名单读取，不把未知字段透传给服务层。
 */
import { type RouteDefinition } from 'cloudbaseone/runtime/core'
import { type ApiPayload, type ApiScope, okResult, readBody, requireIdentity } from '../lib/response'
import { createAuthGuards, createMethodGuard } from '../middleware/auth'
import { addChild, bootstrap, listChildren } from '../services/family'

/** 从请求体读取非空字符串字段 */
function readString(body: Record<string, unknown>, key: string, fallback = ''): string {
    const value = body[key]
    return typeof value === 'string' ? value : fallback
}

/** 登录引导：免鉴权，从云上下文取 OPENID 注册/解析并签发令牌 */
const bootstrapRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/family/bootstrap',
    guards: [createMethodGuard('family/bootstrap', ['POST'])],
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const result = await bootstrap({
            nickname: readString(body, 'nickname'),
            avatarUrl: readString(body, 'avatarUrl'),
            privacyVersion: readString(body, 'privacyVersion'),
        }, ctx.scope.runtimeContext)
        return okResult(ctx.scope, result)
    },
}

/** 孩子列表：Bearer 鉴权 */
const listChildrenRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/family/children',
    guards: createAuthGuards('family/children', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const result = await listChildren(requireIdentity(ctx.scope))
        return okResult(ctx.scope, result)
    },
}

/** 添加孩子：Bearer 鉴权，childId 由客户端生成（服务端校验正整数） */
const addChildRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/family/child-add',
    guards: createAuthGuards('family/child-add', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const childId = body['childId']
        const result = await addChild(requireIdentity(ctx.scope), {
            nickname: readString(body, 'nickname'),
            grade: readString(body, 'grade'),
            childId: typeof childId === 'number' ? childId : 0,
        })
        return okResult(ctx.scope, result)
    },
}

export const familyRoutes: readonly RouteDefinition<ApiScope, ApiPayload>[] = [
    bootstrapRoute,
    listChildrenRoute,
    addChildRoute,
]
