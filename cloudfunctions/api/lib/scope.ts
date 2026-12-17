/**
 * api 租户范围裁决：解析家长 actAs 目标孩子，并断言资源归属，防止跨家庭/跨孩子越权访问。
 * 复用约定：身份上下文由 lib/auth 提供，本模块只做归属判断与 userFilter 构造，不访问数据库；
 * 越权统一按 NOT_FOUND 处理（不泄露资源是否存在），无 actAs 目标按 ACT_AS_REQUIRED 处理。
 * 关键约束：家庭边界强制一致；家长只能访问本人家庭下已绑定孩子的数据；所有SQL查询须带 userFilter。
 */
import { ApiError } from './errors'

/** 调用者身份上下文：家庭、成员、角色与可见孩子集合 */
export interface IdentityScope {
    readonly familyId: number
    readonly memberId: number
    readonly role: 'owner' | 'parent' | 'child'
    /** 令牌携带的版本号，用于查库二次校验是否已吊销 */
    readonly tokenVersion: number
    /** 当前生效的孩子（家长 actAs 后为被查看孩子，孩子角色为自身档案） */
    readonly activeChildId: number | null
    /** 该成员可见的孩子档案 ID 集合 */
    readonly visibleChildIds: readonly number[]
}

/** 资源归属：带家庭 ID 与孩子 ID 的数据库行 */
export interface OwnedResource {
    readonly familyId: number
    readonly childId: number
}

/** 查询范围过滤器：所有业务查询必须合并此条件 */
export interface UserFilter {
    readonly familyId: number
    readonly childIds: readonly number[]
}

/** 解析当前生效孩子 ID：孩子角色取自身档案，家长须已 actAs；缺失或越界抛错 */
export function resolveActiveChildId(identity: IdentityScope): number {
    if (identity.activeChildId === null) {
        throw new ApiError('ACT_AS_REQUIRED', '请先选择孩子')
    }
    if (!identity.visibleChildIds.includes(identity.activeChildId)) {
        throw new ApiError('NOT_FOUND', '资源不存在')
    }
    return identity.activeChildId
}

/** 从可选入参解析读查询目标孩子：未提供回落到当前生效孩子；越权按 NOT_FOUND 处理 */
export function resolveVisibleChildId(identity: IdentityScope, requestedChildId: unknown): number {
    if (requestedChildId === undefined || requestedChildId === null || requestedChildId === '') {
        return resolveActiveChildId(identity)
    }
    if (typeof requestedChildId !== 'number' || !Number.isSafeInteger(requestedChildId) || requestedChildId <= 0) {
        throw new ApiError('VALIDATION_FAILED', '孩子标识无效')
    }
    if (!identity.visibleChildIds.includes(requestedChildId)) {
        throw new ApiError('NOT_FOUND', '资源不存在')
    }
    return requestedChildId
}

/** 构造查询范围：家庭边界固定，孩子限定为可见集合（空集合表示无可见数据） */
export function buildUserFilter(identity: IdentityScope): UserFilter {
    return { familyId: identity.familyId, childIds: identity.visibleChildIds }
}

/** 断言资源属于当前家庭且孩子可见，否则按 NOT_FOUND 处理 */
export function assertResourceInScope(resource: OwnedResource, filter: UserFilter): void {
    if (resource.familyId !== filter.familyId || !filter.childIds.includes(resource.childId)) {
        throw new ApiError('NOT_FOUND', '资源不存在')
    }
}

/** 断言目标孩子属于当前家庭且在可见集合内 */
export function assertChildInScope(childId: number, filter: UserFilter): void {
    if (!filter.childIds.includes(childId)) {
        throw new ApiError('NOT_FOUND', '资源不存在')
    }
}
