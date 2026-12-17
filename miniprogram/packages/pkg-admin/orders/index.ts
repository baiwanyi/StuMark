/**
 * 家长中心-订单查询：按状态筛选订单列表，展示金额、点数与发货状态。
 * 复用约定：数据经 services/billing 的 listOrders；空态复用 empty-state；时间展示在页面内格式化。
 * 关键约束：订单按家庭由服务端过滤；本页只读，不含下单与补单操作（支付能力未开放）。
 */
import { waitForBootstrapped } from '../../../app'
import { listOrders, type Order } from '../../../services/billing'

/** 订单状态到展示文案 */
const STATUS_TEXT: Readonly<Record<string, string>> = {
    created: '待支付', paid: '已支付', delivered: '已发放',
    failed: '失败', refunded: '已退款', closed: '已关闭',
}

/** 后端时间字段转展示文本 */
function toTimeText(value: unknown): string {
    if (typeof value !== 'string' || value.length < 16) return ''
    return `${value.slice(0, 10)} ${value.slice(11, 16)}`
}

interface OrderRow extends Order {
    readonly statusText: string
    readonly amountText: string
    readonly timeText: string
}

Page({
    data: {
        title: '订单查询',
        rows: [] as OrderRow[],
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
        await this.loadOrders(0)
    },
    async loadOrders(offset: number): Promise<void> {
        this.setData({ isLoading: true })
        try {
            const result = await listOrders('', 20, offset)
            const rows = result.items.map((item): OrderRow => ({
                ...item,
                statusText: STATUS_TEXT[item.status] ?? item.status,
                amountText: (item.amountFen / 100).toFixed(2),
                timeText: toTimeText(item.createdAt),
            }))
            this.setData({
                rows: offset === 0 ? rows : [...this.data.rows, ...rows],
                offset: offset + rows.length,
                hasMore: this.data.offset + result.items.length < result.total,
            })
        } catch (error) {
            this.setData({ errorMessage: error instanceof Error ? error.message : '订单加载失败' })
        } finally {
            this.setData({ isLoading: false })
        }
    },
    onLoadMore(): void {
        if (this.data.hasMore && !this.data.isLoading) void this.loadOrders(this.data.offset)
    },
    onRetry(): void {
        void this.reload()
    },
})
