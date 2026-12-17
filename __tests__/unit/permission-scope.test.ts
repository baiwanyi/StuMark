/**
 * 权限与租户范围单元测试：覆盖角色权限矩阵、actAs 目标解析与资源归属断言。
 * 复用约定：直接调用 api/lib 的纯函数，不启动云函数、不访问数据库与环境变量。
 * 关键约束：越权路径必须抛错而非返回数据；跨家庭与跨孩子一律按 NOT_FOUND 处理。
 */
import { describe, expect, it } from 'vitest'
import { ApiError, isApiError } from '../../cloudfunctions/api/lib/errors'
import { assertPermission, roleHasPermission } from '../../cloudfunctions/api/lib/permission'
import {
    assertChildInScope,
    assertResourceInScope,
    buildUserFilter,
    resolveActiveChildId,
    resolveVisibleChildId,
    type IdentityScope,
} from '../../cloudfunctions/api/lib/scope'

/** 构造家长身份：可见两个孩子，当前 actAs 第一个 */
function makeParentScope(activeChildId: number | null = 11): IdentityScope {
    return {
        familyId: 1,
        memberId: 100,
        role: 'parent',
        tokenVersion: 1,
        activeChildId,
        visibleChildIds: [11, 12],
    }
}

describe('permission', () => {
    it('角色权限矩阵：孩子仅可查看积分，家长不可管理家庭，业主拥有全部', () => {
        expect(roleHasPermission('child', 'point:view')).toBe(true)
        expect(roleHasPermission('child', 'task:manage')).toBe(false)
        expect(roleHasPermission('parent', 'family:manage')).toBe(false)
        expect(roleHasPermission('parent', 'point:adjust')).toBe(true)
        expect(roleHasPermission('owner', 'family:manage')).toBe(true)
        expect(roleHasPermission('owner', 'billing:manage')).toBe(true)
    })

    it('assertPermission 对无权限角色抛出 FORBIDDEN', () => {
        expect(() => assertPermission('child', 'point:adjust')).toThrow(ApiError)
        try {
            assertPermission('child', 'point:adjust')
        } catch (error) {
            expect(isApiError(error)).toBe(true)
            if (isApiError(error)) expect(error.code).toBe('FORBIDDEN')
        }
        expect(() => assertPermission('owner', 'point:adjust')).not.toThrow()
    })
})

describe('scope', () => {
    it('resolveActiveChildId：未 actAs 抛 ACT_AS_REQUIRED，越界孩子按 NOT_FOUND', () => {
        expect(resolveActiveChildId(makeParentScope(11))).toBe(11)
        try {
            resolveActiveChildId(makeParentScope(null))
        } catch (error) {
            expect(isApiError(error)).toBe(true)
            if (isApiError(error)) expect(error.code).toBe('ACT_AS_REQUIRED')
        }
        try {
            resolveActiveChildId(makeParentScope(99))
        } catch (error) {
            expect(isApiError(error)).toBe(true)
            if (isApiError(error)) expect(error.code).toBe('NOT_FOUND')
        }
    })

    it('resolveVisibleChildId：传入可见孩子直接返回，未传回落到当前生效孩子', () => {
        expect(resolveVisibleChildId(makeParentScope(11), 12)).toBe(12)
        expect(resolveVisibleChildId(makeParentScope(11), undefined)).toBe(11)
        expect(resolveVisibleChildId(makeParentScope(11), null)).toBe(11)
    })

    it('resolveVisibleChildId：多孩子家长无 actAs 目标时凭传入孩子可用', () => {
        expect(resolveVisibleChildId(makeParentScope(null), 12)).toBe(12)
    })

    it('resolveVisibleChildId：越界孩子按 NOT_FOUND，非法类型按 VALIDATION_FAILED', () => {
        expect(() => resolveVisibleChildId(makeParentScope(null), 99)).toThrow(ApiError)
        expect(() => resolveVisibleChildId(makeParentScope(null), '12')).toThrow(ApiError)
        try {
            resolveVisibleChildId(makeParentScope(null), 99)
        } catch (error) {
            expect(isApiError(error)).toBe(true)
            if (isApiError(error)) expect(error.code).toBe('NOT_FOUND')
        }
        try {
            resolveVisibleChildId(makeParentScope(null), '12')
        } catch (error) {
            expect(isApiError(error)).toBe(true)
            if (isApiError(error)) expect(error.code).toBe('VALIDATION_FAILED')
        }
    })

    it('buildUserFilter 固定家庭边界并透传可见孩子集合', () => {
        expect(buildUserFilter(makeParentScope())).toEqual({ familyId: 1, childIds: [11, 12] })
    })

    it('assertResourceInScope：跨家庭与跨孩子均按 NOT_FOUND', () => {
        const filter = buildUserFilter(makeParentScope())
        expect(() => assertResourceInScope({ familyId: 1, childId: 11 }, filter)).not.toThrow()
        expect(() => assertResourceInScope({ familyId: 2, childId: 11 }, filter)).toThrow(ApiError)
        expect(() => assertResourceInScope({ familyId: 1, childId: 99 }, filter)).toThrow(ApiError)
    })

    it('assertChildInScope：拒绝可见集合外的孩子', () => {
        const filter = buildUserFilter(makeParentScope())
        expect(() => assertChildInScope(12, filter)).not.toThrow()
        expect(() => assertChildInScope(99, filter)).toThrow(ApiError)
    })
})
