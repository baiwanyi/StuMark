/**
 * 自定义 tabBar 同步工具：在 tab 页 onShow 时通知 custom-tab-bar 更新选中态。
 * 复用约定：页面只传入当前页实例与 tab 序号，不直接依赖组件内部字段。
 * 关键约束：page 实例无 getTabBar 或组件未挂载时静默跳过，避免非 tab 页面报错。
 */
export function syncTabBar(page: unknown, selected: number): void {
    if (typeof page !== 'object' || page === null) {
        return
    }
    const getTabBar: unknown = Reflect.get(page, 'getTabBar')
    if (typeof getTabBar !== 'function') {
        return
    }
    const tabBar: unknown = Reflect.apply(getTabBar, page, [])
    if (typeof tabBar !== 'object' || tabBar === null) {
        return
    }
    const setData: unknown = Reflect.get(tabBar, 'setData')
    if (typeof setData !== 'function') {
        return
    }
    Reflect.apply(setData, tabBar, [{ selected }])
}
