/**
 * 家长中心-孩子管理：展示孩子档案，支持停用与恢复；新增孩子复用 family/addChild。
 * 复用约定：数据经 services/admin 的 listChildren/setChildStatus；新增孩子经 services/auth 所在会话的 family 服务不可用，
 * 本页仅做列表与停启，新增入口由绑定页承担。
 * 关键约束：仅 owner 角色可见，服务端二次校验；停启为 archived/active 状态切换，提交后刷新列表。
 */
import { waitForBootstrapped } from '../../../app'
import { listChildren, setChildStatus } from '../../../services/admin'

interface ChildRow {
    readonly id: number
    readonly name: string
    readonly grade: string
    readonly status: string
    readonly statusText: string
}

Page({
    data: {
        title: '孩子管理',
        rows: [] as ChildRow[],
        isLoading: false,
        errorMessage: '',
    },
    async onLoad(): Promise<void> {
        await waitForBootstrapped()
        await this.loadChildren()
    },
    async loadChildren(): Promise<void> {
        this.setData({ isLoading: true, errorMessage: '' })
        try {
            const result = await listChildren()
            this.setData({
                rows: result.children.map((item): ChildRow => ({
                    id: item.id,
                    name: item.name,
                    grade: item.grade,
                    status: item.status,
                    statusText: item.status === 'active' ? '启用' : '已停用',
                })),
            })
        } catch (error) {
            this.setData({ errorMessage: error instanceof Error ? error.message : '孩子列表加载失败' })
        } finally {
            this.setData({ isLoading: false })
        }
    },
    async onToggleStatus(event: { readonly currentTarget: { readonly dataset: { readonly id?: number; readonly status?: string } } }): Promise<void> {
        const childId = event.currentTarget.dataset.id
        const status = event.currentTarget.dataset.status
        if (typeof childId !== 'number' || (status !== 'active' && status !== 'archived')) return
        const next = status === 'active' ? 'archived' : 'active'
        try {
            const result = await setChildStatus(childId, next)
            if (!result.changed) {
                wx.showToast({ title: '操作未生效，请检查权限', icon: 'none' })
                return
            }
            wx.showToast({ title: next === 'active' ? '已恢复' : '已停用', icon: 'success' })
            await this.loadChildren()
        } catch (error) {
            wx.showToast({ title: error instanceof Error ? error.message : '操作失败', icon: 'none' })
        }
    },
    onAddChild(): void {
        wx.navigateTo({ url: '/packages/pkg-admin/bind-child/index' })
    },
    onRetry(): void {
        void this.loadChildren()
    },
})
