/**
 * 成长周报-列表页：按年展示周报条目与分析状态，提供新建入口。
 * 复用约定：数据经 services/learning 的 listWeekly；新建跳转编辑页并以当前 ISO 年周为默认值。
 * 关键约束：周次由 shared/utils/weekly 的 ISO 周计算；页面不直接调用云函数；空态提供新建动作。
 */
import { waitForBootstrapped } from '../../../../app'
import { getSelectedChildId } from '../../../../services/child-scope'
import { listWeekly, type WeeklySummary } from '../../../../services/learning'
import { isoWeekKey, isoWeekNumber } from '../../../../shared/utils/weekly'

Page({
    data: {
        year: 0,
        reports: [] as WeeklySummary[],
        isLoading: false,
    },
    async onLoad(): Promise<void> {
        await waitForBootstrapped()
        const now = Date.now()
        const year = Number(isoWeekKey(now).slice(0, 4))
        this.setData({ year })
        await this.loadReports(year)
    },
    async loadReports(year: number): Promise<void> {
        this.setData({ isLoading: true })
        try {
            const result = await listWeekly(year, 20, 0, getSelectedChildId())
            this.setData({ reports: [...result.items] })
        } catch {
            this.setData({ reports: [] })
        } finally {
            this.setData({ isLoading: false })
        }
    },
    onCreate(): void {
        const now = Date.now()
        const weekNumber = isoWeekNumber(now)
        wx.navigateTo({ url: `/packages/pkg-stumark/weekly/edit/index?year=${this.data.year}&weekNumber=${weekNumber}` })
    },
    onOpenReport(event: { readonly currentTarget: { readonly dataset: { readonly reportId: number } } }): void {
        wx.navigateTo({ url: `/packages/pkg-stumark/weekly/edit/index?reportId=${event.currentTarget.dataset.reportId}` })
    },
})
