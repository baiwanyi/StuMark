/**
 * 积分页：展示成长积分环、月度汇总与积分流水，提供兑换与预支入口。
 * 复用约定：数据经 services/points 的 listPoints/getMonthSummary/createExchange/createAdvance；
 * 流水项复用 point-item 组件，空态用 empty-state；请求标识复用 utils/request-id。
 * 关键约束：兑换项与预支参数在前端做基础校验，服务端最终裁决；写操作携带 requestId 幂等键；
 * 页面不直接调用云函数；加载失败展示可重试错误态。
 */
import {
    createAdvance, createExchange, getMonthSummary, listPoints, type MonthSummary, type PointRecordView,
} from '../../services/points'
import { createRequestId } from '../../utils/request-id'

/** 积分流水展示项 */
interface PointRow {
    readonly id: number
    readonly title: string
    readonly amount: number
    readonly timeText: string
}

/** 兑换项类型 */
const EXCHANGE_ITEMS = [
    { value: 'entertainment', label: '娱乐时间', points: 50 },
    { value: 'cash', label: '现金奖励', points: 100 },
] as const

/** 积分类型到展示文案 */
const TYPE_TEXT: Readonly<Record<string, string>> = {
    task_reward: '作业奖励',
    manual_add: '家长奖励',
    exchange: '积分兑换',
    advance: '积分预支',
    repay: '预支还款',
    month_settle: '月度结算',
}

/** 把后端时间字段转为展示文本：ISO 字符串取日期与时分 */
function toTimeText(value: unknown): string {
    if (typeof value !== 'string' || value.length < 16) return ''
    return `${value.slice(0, 10)} ${value.slice(11, 16)}`
}

/** 把流水 DTO 转成展示项 */
function toRow(item: PointRecordView): PointRow {
    return {
        id: item.id,
        title: TYPE_TEXT[item.type] ?? (item.ruleName || item.reason || '积分变动'),
        amount: item.amount,
        timeText: toTimeText(item.createdAt),
    }
}

Page({
    data: {
        totalPoints: 0,
        summary: null as MonthSummary | null,
        rows: [] as PointRow[],
        offset: 0,
        hasMore: true,
        isLoading: false,
        errorMessage: '',
        showExchange: false,
        exchangeIndex: 0,
        exchangeLabels: EXCHANGE_ITEMS.map((item): string => item.label),
        advanceAmount: '',
        advanceInstallments: '3',
    },
    async onShow(): Promise<void> {
        await this.reload()
    },
    async reload(): Promise<void> {
        this.setData({ offset: 0, hasMore: true, errorMessage: '' })
        await Promise.all([this.loadSummary(), this.loadPoints(0)])
    },
    async loadSummary(): Promise<void> {
        try {
            const summary = await getMonthSummary()
            this.setData({ summary, totalPoints: summary.balance })
        } catch {
            // 汇总失败不影响流水展示
        }
    },
    async loadPoints(offset: number): Promise<void> {
        this.setData({ isLoading: true })
        try {
            const result = await listPoints(20, offset)
            const rows = result.items.map(toRow)
            this.setData({
                rows: offset === 0 ? rows : [...this.data.rows, ...rows],
                offset: offset + rows.length,
                hasMore: this.data.offset + result.items.length < result.total,
            })
        } catch (error) {
            this.setData({ errorMessage: error instanceof Error ? error.message : '流水加载失败' })
        } finally {
            this.setData({ isLoading: false })
        }
    },
    onLoadMore(): void {
        if (this.data.hasMore && !this.data.isLoading) {
            void this.loadPoints(this.data.offset)
        }
    },
    onRetry(): void {
        void this.reload()
    },
    onToggleExchange(): void {
        this.setData({ showExchange: !this.data.showExchange })
    },
    onExchangeChange(event: { readonly detail: { readonly value: string } }): void {
        this.setData({ exchangeIndex: Number(event.detail.value) || 0 })
    },
    async onExchange(): Promise<void> {
        const item = EXCHANGE_ITEMS[this.data.exchangeIndex]
        if (item === undefined) return
        try {
            const result = await createExchange(item.value, item.points, item.label, createRequestId())
            if (result.exchangeId !== null) {
                wx.showToast({ title: '兑换申请已提交', icon: 'success' })
                this.setData({ showExchange: false })
                await this.reload()
            } else {
                wx.showToast({ title: '积分不足或重复申请', icon: 'none' })
            }
        } catch (error) {
            wx.showToast({ title: error instanceof Error ? error.message : '兑换失败', icon: 'none' })
        }
    },
    onAdvanceAmountInput(event: { readonly detail: { readonly value: string } }): void {
        this.setData({ advanceAmount: event.detail.value })
    },
    onAdvanceInstallmentsInput(event: { readonly detail: { readonly value: string } }): void {
        this.setData({ advanceInstallments: event.detail.value })
    },
    async onAdvance(): Promise<void> {
        const amount = Number(this.data.advanceAmount)
        const installments = Number(this.data.advanceInstallments)
        if (!Number.isSafeInteger(amount) || amount <= 0 || !Number.isSafeInteger(installments) || installments <= 0) {
            wx.showToast({ title: '请填写有效的预支金额与分期', icon: 'none' })
            return
        }
        try {
            const result = await createAdvance(amount, installments, '家长申请', createRequestId())
            if (result.advanceId !== null) {
                wx.showToast({ title: '预支申请已提交', icon: 'success' })
                await this.reload()
            } else {
                wx.showToast({ title: '预支申请未受理', icon: 'none' })
            }
        } catch (error) {
            wx.showToast({ title: error instanceof Error ? error.message : '预支失败', icon: 'none' })
        }
    },
})
