/**
 * family 域路由：bootstrap（免鉴权）、孩子列表/添加/停启、家庭码读取与轮换、孩子 PIN 设置、代操作票据签发/撤销。
 * 复用约定：路由声明复用 middleware/auth 的方法与鉴权守卫，业务编排委托 services/family，
 * 响应经 lib/response 的 okResult 构造六字段包络。
 * 关键约束：bootstrap 必须 POST 且不挂鉴权守卫，身份只从云上下文 OPENID 获取；
 * 其余路由走 Bearer 鉴权；请求体字段在 handler 内白名单读取，不把未知字段透传给服务层。
 */
import { type RouteDefinition } from 'cloudbaseone/runtime/core'
import { type ApiPayload, type ApiScope, okResult, readBody, requireIdentity } from '../lib/response'
import { createAuthGuards, createMethodGuard } from '../middleware/auth'
import { issueActAsTicket, revokeActAsTicket } from '../services/act-as'
import { addChild, bootstrap, getFamilyCode, listChildren, rotateFamilyCode, setChildPin } from '../services/family'

/** 从请求体读取非空字符串字段 */
function readString(body: Record<string, unknown>, key: string, fallback = ''): string {
    const value = body[key]
    return typeof value === 'string' ? value : fallback
}

/** 从同意对象读取布尔标志，缺失或类型不符按未同意处理 */
function readConsent(consents: Record<string, unknown>, key: string): boolean {
    return consents[key] === true
}

/** 登录引导：免鉴权，从云上下文取 OPENID 注册/解析并签发令牌 */
const bootstrapRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/family/bootstrap',
    guards: [createMethodGuard('family/bootstrap', ['POST'])],
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const rawConsents = body['consents']
        const consents: Record<string, unknown> = typeof rawConsents === 'object'
            && rawConsents !== null && !Array.isArray(rawConsents)
            ? rawConsents as Record<string, unknown>
            : {}
        const result = await bootstrap({
            nickname: readString(body, 'nickname'),
            avatarUrl: readString(body, 'avatarUrl'),
            privacyVersion: readString(body, 'privacyVersion'),
            consents: {
                privacyPolicy: readConsent(consents, 'privacyPolicy'),
                childrenRules: readConsent(consents, 'childrenRules'),
                creditTerms: readConsent(consents, 'creditTerms'),
                membershipAgreement: readConsent(consents, 'membershipAgreement'),
            },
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

/** 读取当前家庭码：Bearer 鉴权，家长专属 */
const familyCodeRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/family/code',
    guards: createAuthGuards('family/code', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const result = await getFamilyCode(requireIdentity(ctx.scope))
        return okResult(ctx.scope, result)
    },
}

/** 设置/重置孩子 PIN：Bearer 鉴权，家长专属 */
const childPinRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/family/child-pin',
    guards: createAuthGuards('family/child-pin', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const childId = body['childId']
        const result = await setChildPin(requireIdentity(ctx.scope), {
            childId: typeof childId === 'number' ? childId : 0,
            nickname: readString(body, 'nickname'),
            pin: body['pin'],
        })
        return okResult(ctx.scope, result)
    },
}

/** 轮换家庭码：Bearer 鉴权，家长专属，新码由服务端生成 */
const familyCodeRotateRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/family/code-rotate',
    guards: createAuthGuards('family/code-rotate', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const result = await rotateFamilyCode(requireIdentity(ctx.scope))
        return okResult(ctx.scope, result)
    },
}

/** 签发代操作票据：Bearer 鉴权，家长凭孩子 PIN 换取 30 分钟票据 */
const actAsIssueRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/family/act-as-issue',
    guards: createAuthGuards('family/act-as-issue', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const childId = body['childId']
        const result = await issueActAsTicket(requireIdentity(ctx.scope),
            typeof childId === 'number' ? childId : -1, body['pin'])
        return okResult(ctx.scope, result)
    },
}

/** 撤销代操作票据：Bearer 鉴权，家长主动失效票据 */
const actAsRevokeRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/family/act-as-revoke',
    guards: createAuthGuards('family/act-as-revoke', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        await revokeActAsTicket(requireIdentity(ctx.scope), readString(body, 'ticket'))
        return okResult(ctx.scope, { revoked: true })
    },
}

export const familyRoutes: readonly RouteDefinition<ApiScope, ApiPayload>[] = [
    bootstrapRoute,
    listChildrenRoute,
    addChildRoute,
    childPinRoute,
    familyCodeRoute,
    familyCodeRotateRoute,
    actAsIssueRoute,
    actAsRevokeRoute,
]
