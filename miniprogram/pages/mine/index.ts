/**
 * 我的页面：个人中心入口，按角色显隐家长中心，并展示点数余额与套餐入口。
 * 复用约定：tab 页 onShow 同步自定义 tabBar；权限显隐复用 store/session 的 can；余额经 services/points 查询。
 * 关键约束：前端显隐仅作展示，服务端仍做角色校验；孩子视角不展示家长中心与付费入口；不直接调用云函数。
 */
import { waitForBootstrapped } from '../../app'
import { deactivateActAs, isActingAs } from '../../services/child-scope'
import { getCreditBalance } from '../../services/points'
import { can, getSession } from '../../store/session'
import { syncTabBar } from '../../utils/tab-bar'

Page({
    data: {
        nickname: '学迹用户',
        isParent: false,
        canViewCredit: false,
        creditBalance: 0,
        hasCredit: false,
        isActingAs: false,
    },
    async onShow(): Promise<void> {
        syncTabBar(this, 2)
        await waitForBootstrapped()
        const session = getSession()
        this.setData({
            isParent: can('family:manage'),
            canViewCredit: can('quota:view'),
            isActingAs: isActingAs(),
        })
        if (session.accessToken === null || !this.data.canViewCredit) return
        try {
            const balance = await getCreditBalance()
            this.setData({ creditBalance: balance.balance, hasCredit: true })
        } catch {
            this.setData({ hasCredit: false })
        }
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
    onOpenPrivacy(): void {
        wx.navigateTo({ url: '/packages/pkg-admin/privacy/index' })
    },
    onOpenHelp(): void {
        wx.navigateTo({ url: '/packages/pkg-admin/help/index' })
    },
    onOpenAgreements(): void {
        wx.navigateTo({ url: '/packages/pkg-admin/agreement/index' })
    },
    async onExitActAs(): Promise<void> {
        await deactivateActAs()
        this.setData({ isActingAs: false })
        wx.showToast({ title: '已切回本人视角', icon: 'success' })
        wx.reLaunch({ url: '/pages/home/index' })
    },
    onOpenShareCard(): void {
        wx.navigateTo({ url: '/packages/pkg-share/share/card/index' })
    },
})
