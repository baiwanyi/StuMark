/**
 * 权限可见性行为：按当前会话角色计算权限点可见性，供页面一次性 setData 给 WXML。
 * 复用约定：权限判断复用 store/session 的 can；页面在 onShow 时调用 refreshPermissions。
 * 关键约束：前端只做入口显隐，服务端必须二次校验权限。
 */
import { type PermissionKey } from '../shared/types/permissions'
import { can as canPermission } from '../store/session'

export const permissionVisibilityBehavior = Behavior({
    data: {
        visiblePermissions: {} as Record<string, boolean>,
    },
    methods: {
        /** 判断单个权限点是否可见 */
        isPermissionVisible(permission: PermissionKey): boolean {
            return canPermission(permission)
        },
        /** 批量刷新权限点可见性 */
        refreshPermissions(permissions: readonly PermissionKey[]): void {
            const visiblePermissions: Record<string, boolean> = {}
            for (const permission of permissions) {
                visiblePermissions[permission] = canPermission(permission)
            }
            this.setData({ visiblePermissions })
        },
    },
})
