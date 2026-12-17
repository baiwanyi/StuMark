/**
 * 我的页面：个人中心入口骨架，聚合家庭、孩子、点数与家长中心入口。
 * 复用约定：tab 页 onShow 同步自定义 tabBar 选中态；入口只做 navigateTo 转发。
 * 关键约束：红包/付费入口按角色与端类型隐藏由 S4 接入；页面不直接请求云函数。
 */
import { syncTabBar } from '../../utils/tab-bar'

Page({
    data: {
        nickname: '未登录',
    },
    onShow(): void {
        syncTabBar(this, 2)
    },
    onOpenChildren(): void {
        wx.navigateTo({ url: '/packages/pkg-admin/children/index' })
    },
    onOpenBindChild(): void {
        wx.navigateTo({ url: '/packages/pkg-admin/bind-child/index' })
    },
    onOpenRules(): void {
        wx.navigateTo({ url: '/packages/pkg-admin/rules/index' })
    },
    onOpenMembership(): void {
        wx.navigateTo({ url: '/packages/pkg-admin/membership/index' })
    },
    onOpenOrders(): void {
        wx.navigateTo({ url: '/packages/pkg-admin/orders/index' })
    },
    onOpenCredits(): void {
        wx.navigateTo({ url: '/packages/pkg-admin/credits/index' })
    },
    onOpenUsage(): void {
        wx.navigateTo({ url: '/packages/pkg-admin/ai-usage/index' })
    },
    onOpenAudit(): void {
        wx.navigateTo({ url: '/packages/pkg-admin/audit/index' })
    },
    onOpenShareCard(): void {
        wx.navigateTo({ url: '/packages/pkg-share/share/card/index' })
    },
})
