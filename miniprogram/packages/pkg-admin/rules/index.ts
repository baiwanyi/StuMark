/**
 * 家长中心-规则配置：展示家庭积分与兑换规则的当前配置（只读）。
 * 复用约定：数据经 services/admin 的 listOptions；选项值以 jsonb 原样展示，页面内做字符串化。
 * 关键约束：本轮仅展示，不提供写入（规则编辑写入将在权限与审计完善后开放）；由服务端按家庭过滤。
 */
import { waitForBootstrapped } from '../../../app'
import { listOptions, type FamilyOption } from '../../../services/admin'

interface OptionView extends FamilyOption {
    readonly valueText: string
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

Page({
    data: {
        title: '规则配置',
        rows: [] as OptionView[],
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
                })),
            })
        } catch (error) {
            this.setData({ errorMessage: error instanceof Error ? error.message : '规则加载失败' })
        } finally {
            this.setData({ isLoading: false })
        }
    },
    onRetry(): void {
        void this.loadOptions()
    },
})
