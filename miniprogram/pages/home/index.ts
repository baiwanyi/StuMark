/**
 * 首页看板：展示成长积分、AI 点数与待办作业入口，当前展示框架占位数据。
 * 复用约定：tab 页 onShow 同步自定义 tabBar 选中态；业务数据后续经 services 层拉取。
 * 关键约束：页面不直接调用云函数；孩子视角不展示余额与付费入口。
 */
import { syncTabBar } from '../../utils/tab-bar'

Page({
    data: {
        points: 0,
        creditBalance: 0,
        pendingTaskCount: 0,
    },
    onShow(): void {
        syncTabBar(this, 0)
    },
    onOpenTasks(): void {
        wx.switchTab({ url: '/pages/task/list/index' })
    },
    onOpenPoints(): void {
        wx.navigateTo({ url: '/pages/points/index' })
    },
    onOpenAdmin(): void {
        wx.navigateTo({ url: '/packages/pkg-admin/children/index' })
    },
})
