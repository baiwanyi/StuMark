/**
 * 跨端权限契约：家庭角色、权限点常量与角色权限矩阵，供小程序可见性判断与服务端校验共用。
 * 复用约定：权限点以「资源:动作」命名；服务端仍须独立校验，前端矩阵仅用于界面显隐。
 * 关键约束：角色只增不改语义；调整权限矩阵时同步更新接口守卫与测试。
 */

/** 家庭角色清单 */
export const FAMILY_ROLES = ['owner', 'parent', 'child'] as const

/** 家庭角色类型 */
export type FamilyRole = (typeof FAMILY_ROLES)[number]

/** 权限点常量 */
export const PERMISSIONS = {
    familyManage: 'family:manage',
    memberManage: 'member:manage',
    taskManage: 'task:manage',
    taskReview: 'task:review',
    pointView: 'point:view',
    pointAdjust: 'point:adjust',
    exchangeManage: 'exchange:manage',
    quotaView: 'quota:view',
    billingManage: 'billing:manage',
    adminView: 'admin:view',
} as const

/** 权限点类型 */
export type PermissionKey = (typeof PERMISSIONS)[keyof typeof PERMISSIONS]

/** 角色权限矩阵：child 仅拥有查看类权限，owner 拥有全部权限 */
export const ROLE_PERMISSIONS: Readonly<Record<FamilyRole, readonly PermissionKey[]>> = {
    owner: [
        PERMISSIONS.familyManage,
        PERMISSIONS.memberManage,
        PERMISSIONS.taskManage,
        PERMISSIONS.taskReview,
        PERMISSIONS.pointView,
        PERMISSIONS.pointAdjust,
        PERMISSIONS.exchangeManage,
        PERMISSIONS.quotaView,
        PERMISSIONS.billingManage,
        PERMISSIONS.adminView,
    ],
    parent: [
        PERMISSIONS.taskManage,
        PERMISSIONS.taskReview,
        PERMISSIONS.pointView,
        PERMISSIONS.pointAdjust,
        PERMISSIONS.exchangeManage,
        PERMISSIONS.quotaView,
    ],
    child: [PERMISSIONS.pointView],
}
