/**
 * 家长中心-操作日志：按家庭展示审计记录，含动作、结果、原因与时间。
 * 复用约定：数据经 services/admin 的 listAudit；空态复用 empty-state；时间展示在页面内格式化。
 * 关键约束：审计只读且由服务端按家庭过滤；不记录儿童内容明文，前端仅展示白名单字段。
 */
import { waitForBootstrapped } from '../../../app'
import { listAudit, type AuditRow } from '../../../services/admin'

interface AuditView extends AuditRow {
    readonly timeText: string
}

/** 后端时间字段转展示文本 */
function toTimeText(value: unknown): string {
    if (typeof value !== 'string' || value.length < 16) return ''
    return `${value.slice(0, 10)} ${value.slice(11, 16)}`
}

Page({
    data: {
        title: '操作日志',
        rows: [] as AuditView[],
        offset: 0,
        hasMore: true,
        isLoading: false,
        errorMessage: '',
    },
    async onLoad(): Promise<void> {
        await waitForBootstrapped()
        await this.reload()
    },
    async reload(): Promise<void> {
        this.setData({ offset: 0, hasMore: true, errorMessage: '' })
        await this.loadAudit(0)
    },
    async loadAudit(offset: number): Promise<void> {
        this.setData({ isLoading: true })
        try {
            const result = await listAudit(20, offset)
            const rows = result.items.map((item): AuditView => ({
                ...item,
                timeText: toTimeText(item.createdAt),
            }))
            this.setData({
                rows: offset === 0 ? rows : [...this.data.rows, ...rows],
                offset: offset + rows.length,
                hasMore: this.data.offset + result.items.length < result.total,
            })
        } catch (error) {
            this.setData({ errorMessage: error instanceof Error ? error.message : '日志加载失败' })
        } finally {
            this.setData({ isLoading: false })
        }
    },
    onLoadMore(): void {
        if (this.data.hasMore && !this.data.isLoading) void this.loadAudit(this.data.offset)
    },
    onRetry(): void {
        void this.reload()
    },
})
