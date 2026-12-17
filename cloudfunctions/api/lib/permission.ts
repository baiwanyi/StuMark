/**
 * api 权限点校验：基于共享角色权限矩阵判断家庭成员可执行的操作，服务端独立裁决不信任前端可见性。
 * 复用约定：权限矩阵直接读 @shared-types/permissions 的 ROLE_PERMISSIONS，与小程序界面显隐同源但各自判断。
 * 关键约束：未知角色或无该权限点一律拒绝；actAs 场景须传入实际生效角色；
 * 权限拒绝抛出 FORBIDDEN 的 ApiError，由入口归一为包络，不暴露角色与权限点细节。
 */
import { ROLE_PERMISSIONS, type FamilyRole, type PermissionKey } from '@shared-types/permissions'
import { ApiError } from './errors'

/** 判断角色是否拥有权限点 */
export function roleHasPermission(role: FamilyRole, permission: PermissionKey): boolean {
    const granted = ROLE_PERMISSIONS[role]
    return granted !== undefined && granted.includes(permission)
}

/** 断言角色拥有权限点，否则抛出 FORBIDDEN */
export function assertPermission(role: FamilyRole, permission: PermissionKey): void {
    if (!roleHasPermission(role, permission)) {
        throw new ApiError('FORBIDDEN', '没有操作权限')
    }
}
