/**
 * 家长中心-孩子管理：展示孩子档案，支持停用/恢复、家庭码复制与轮换、为孩子设置或重置 PIN。
 * 复用约定：孩子列表与停启经 services/admin，家庭码与 PIN 经 services/family，新增孩子入口由绑定页承担。
 * 关键约束：仅 owner 角色可见，服务端二次校验；家庭码轮换与 PIN 重置均二次确认，
 * 轮换后旧码立即失效、孩子须凭新码登录，PIN 为 6 位数字且不在本地持久化。
 */
import { waitForBootstrapped } from '../../../app'
import { listChildren, setChildStatus } from '../../../services/admin'
import { getFamilyCode, rotateFamilyCode, setChildPin } from '../../../services/family'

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
        familyCode: '',
        isRotatingCode: false,
        pinChildId: 0,
        pinChildName: '',
        pinValue: '',
        isSavingPin: false,
        isLoading: false,
        errorMessage: '',
    },
    async onLoad(): Promise<void> {
        await waitForBootstrapped()
        await Promise.all([this.loadChildren(), this.loadFamilyCode()])
    },
    async loadFamilyCode(): Promise<void> {
        try {
            const result = await getFamilyCode()
            this.setData({ familyCode: result.found ? result.code : '' })
        } catch {
            this.setData({ familyCode: '' })
        }
    },
    onCopyFamilyCode(): void {
        if (this.data.familyCode.length === 0) return
        wx.setClipboardData({ data: this.data.familyCode })
    },
    onRotateFamilyCode(): void {
        if (this.data.isRotatingCode) return
        wx.showModal({
            title: '轮换家庭码',
            content: '轮换后旧码立即失效，孩子需凭新码重新登录。确认轮换？',
            success: (result): void => {
                if (result.confirm) void this.confirmRotateFamilyCode()
            },
        })
    },
    async confirmRotateFamilyCode(): Promise<void> {
        this.setData({ isRotatingCode: true })
        try {
            const result = await rotateFamilyCode()
            if (!result.found || result.code.length === 0) {
                wx.showToast({ title: '轮换失败，请重试', icon: 'none' })
                return
            }
            this.setData({ familyCode: result.code })
            wx.showToast({ title: '新码已生成，请重新复制', icon: 'success' })
        } catch (error) {
            wx.showToast({ title: error instanceof Error ? error.message : '轮换失败', icon: 'none' })
        } finally {
            this.setData({ isRotatingCode: false })
        }
    },
    onOpenPin(event: { readonly currentTarget: { readonly dataset: Record<string, unknown> } }): void {
        const id = event.currentTarget.dataset['id']
        const name = event.currentTarget.dataset['name']
        if (typeof id !== 'number' || typeof name !== 'string') return
        this.setData({ pinChildId: id, pinChildName: name, pinValue: '' })
    },
    onPinInput(event: { readonly detail: { readonly value: string } }): void {
        this.setData({ pinValue: event.detail.value })
    },
    onClosePin(): void {
        this.setData({ pinChildId: 0, pinValue: '' })
    },
    async onSavePin(): Promise<void> {
        if (this.data.pinChildId <= 0 || !/^\d{6}$/.test(this.data.pinValue)) {
            wx.showToast({ title: '请输入 6 位数字 PIN', icon: 'none' })
            return
        }
        this.setData({ isSavingPin: true })
        try {
            const result = await setChildPin(this.data.pinChildId, this.data.pinChildName, this.data.pinValue)
            wx.showToast({ title: result.ok ? 'PIN 已设置' : '设置失败', icon: result.ok ? 'success' : 'none' })
            if (result.ok) this.onClosePin()
        } catch (error) {
            wx.showToast({ title: error instanceof Error ? error.message : '设置失败', icon: 'none' })
        } finally {
            this.setData({ isSavingPin: false })
        }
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
