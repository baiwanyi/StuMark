/**
 * api 路由守卫：方法白名单与 Bearer JWT 鉴权，声明式挂到各业务路由。
 * 复用约定：鉴权复用 lib/auth 的 verifyAccessToken，作用域复用 lib/response 的 ApiScope，
 * 方法断言与 Bearer 解析复用 cloudbaseone/runtime/middleware 原语。
 * 关键约束：方法守卫先置空动作再断言，保证 405 响应 action 为初值；鉴权守卫成功后回填
 * identity（由 claims 派生），handler 不再重复验签；令牌版本与账户状态由服务层查库二次校验。
 */
import { assertMethodAllowed, extractBearerToken, type HttpGuard } from 'cloudbaseone/runtime/middleware'
import { verifyAccessToken } from '../lib/auth'
import { ApiError } from '../lib/errors'
import { type ApiScope } from '../lib/response'

/** 动作未识别时的初值：方法校验失败时保留在作用域 */
const UNKNOWN_ACTION = 'api/unknown'

/** 方法守卫：先置空动作、断言方法，通过后才写入真实动作名 */
export function createMethodGuard(action: string, allowed: readonly string[]): HttpGuard<ApiScope> {
    return (request, scope): void => {
        scope.action = UNKNOWN_ACTION
        assertMethodAllowed(request.method, allowed)
        scope.action = action
    }
}

/** Bearer 鉴权守卫：解析令牌、验签与过期，回填 identity；失败抛 VALIDATION_FAILED */
export const bearerAuthGuard: HttpGuard<ApiScope> = (request, scope): void => {
    const token = extractBearerToken(request.headers['authorization'] ?? '')
    if (token === null) {
        throw new ApiError('VALIDATION_FAILED', '请先登录')
    }
    const claims = verifyAccessToken(token)
    scope.identity = {
        familyId: claims.familyId,
        memberId: claims.memberId,
        role: claims.role,
        tokenVersion: claims.tokenVersion,
        activeChildId: claims.childIds.length === 1 ? claims.childIds[0] ?? null : null,
        visibleChildIds: claims.childIds,
    }
}

/** 组合守卫：方法白名单 + Bearer 鉴权，按此顺序执行 */
export function createAuthGuards(action: string, allowed: readonly string[]): readonly HttpGuard<ApiScope>[] {
    return [createMethodGuard(action, allowed), bearerAuthGuard]
}
