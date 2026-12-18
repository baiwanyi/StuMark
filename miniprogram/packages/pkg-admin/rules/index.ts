/**
 * 家长中心-规则配置：展示家庭积分与兑换规则，支持家长按家庭维度编辑选项值。
 * 复用约定：读取经 services/admin 的 listOptions，写入经 updateOption；选项值以 jsonb 原样展示与提交。
 * 关键约束：仅家长角色可进入，服务端二次校验并写审计；前端要求值必须是合法 JSON，非法输入不提交。
 */
import { waitForBootstrapped } from '../../../app'
import { listOptions, updateOption, type FamilyOption } from '../../../services/admin'

interface OptionView extends FamilyOption {
    readonly valueText: string
    readonly draftText: string
    readonly editId: string
}

/** 把 jsonb 选项值转为可展示文本 */
function toValueText(value: unknown): string {
    if (value === null || value === undefined) return ''
    if (typeof value === 'string') return value
    try {
        return JSON.stringify(value)
    } catch {
        return String(value)
    }
}

/** 把 jsonb 选项值转为可直接编辑的合法 JSON 文本 */
function toDraftValue(value: unknown): string {
    return JSON.stringify(value) ?? ''
}

/** 用 category 与 key 组合成编辑项标识 */
function toEditId(category: string, key: string): string {
    return `${category}|${key}`
}

Page({
    data: {
        title: '规则配置',
        rows: [] as OptionView[],
        editingId: '',
        draftValue: '',
        isSaving: false,
        isLoading: false,
        errorMessage: '',
    },
    async onLoad(): Promise<void> {
        await waitForBootstrapped()
        await this.loadOptions()
    },
    async loadOptions(): Promise<void> {
        this.setData({ isLoading: true, errorMessage: '' })
        try {
            const result = await listOptions()
            this.setData({
                rows: result.items.map((item): OptionView => ({
                    ...item,
                    valueText: toValueText(item.value),
                    draftText: toDraftValue(item.value),
                    editId: toEditId(item.category, item.key),
                })),
                editingId: '',
                draftValue: '',
            })
        } catch (error) {
            this.setData({ errorMessage: error instanceof Error ? error.message : '规则加载失败' })
        } finally {
            this.setData({ isLoading: false })
        }
    },
    onStartEdit(event: { readonly currentTarget: { readonly dataset: Record<string, unknown> } }): void {
        const category = event.currentTarget.dataset['category']
        const key = event.currentTarget.dataset['key']
        if (typeof category !== 'string' || typeof key !== 'string') return
        const row = this.data.rows.find((item) => item.category === category && item.key === key)
        if (row === undefined) return
        this.setData({ editingId: row.editId, draftValue: row.draftText })
    },
    onCancelEdit(): void {
        this.setData({ editingId: '', draftValue: '' })
    },
    onDraftInput(event: { readonly detail: { readonly value: string } }): void {
        this.setData({ draftValue: event.detail.value })
    },
    async onSave(event: { readonly currentTarget: { readonly dataset: Record<string, unknown> } }): Promise<void> {
        const category = event.currentTarget.dataset['category']
        const key = event.currentTarget.dataset['key']
        if (typeof category !== 'string' || typeof key !== 'string' || this.data.isSaving) return
        let value: unknown
        try {
            value = JSON.parse(this.data.draftValue)
        } catch {
            wx.showToast({ title: '请输入合法 JSON 值', icon: 'none' })
            return
        }
        this.setData({ isSaving: true })
        try {
            const result = await updateOption(category, key, value)
            if (!result.changed) {
                wx.showToast({ title: '保存失败，请检查权限', icon: 'none' })
                return
            }
            wx.showToast({ title: '已保存', icon: 'success' })
            await this.loadOptions()
        } catch (error) {
            wx.showToast({ title: error instanceof Error ? error.message : '保存失败', icon: 'none' })
        } finally {
            this.setData({ isSaving: false })
        }
    },
    onRetry(): void {
        void this.loadOptions()
    },
})
