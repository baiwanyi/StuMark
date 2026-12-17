/**
 * 首页看板：展示成长积分、AI 点数与学习中心/题库入口，并负责登录态守卫。
 * 复用约定：onShow 等待 app 的会话恢复Promise，无令牌则跳转 onboarding；数据经 services 层拉取。
 * 关键约束：页面不直接调用云函数；孩子视角不展示余额与付费入口；积分数据接口未接入前保留占位值。
 */
import { waitForBootstrapped } from '../../app'
import { getSession } from '../../store/session'
import { syncTabBar } from '../../utils/tab-bar'

Page({
    data: {
        points: 0,
        creditBalance: 0,
        pendingTaskCount: 0,
    },
    async onShow(): Promise<void> {
        syncTabBar(this, 0)
        await waitForBootstrapped()
        if (getSession().accessToken === null) {
            wx.reLaunch({ url: '/pages/onboarding/index' })
        }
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
    onOpenLearning(): void {
        wx.navigateTo({ url: '/packages/pkg-stumark/lesson/list/index' })
    },
    onOpenLibrary(): void {
        wx.navigateTo({ url: '/packages/pkg-tools/library/list/index' })
    },
    onOpenWeekly(): void {
        wx.navigateTo({ url: '/packages/pkg-stumark/weekly/list/index' })
    },
})
