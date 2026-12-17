/**
 * 家长中心-点数中心：展示 AI 点数余额、批次构成、冻结额与流水明细。
 * 复用约定：数据经 services/points 的 getCreditBalance/listCreditBatches/listCreditLedger；空态复用 empty-state；
 * 队列与批次文案在页面内格式化，不新增共享工具。
 * 关键约束：余额与批次为家庭维度，孩子视角由服务端 actAs 与权限拦截；页面不直接调用云函数。
 */
import { waitForBootstrapped } from '../../../app'
import { getCreditBalance, listCreditBatches, listCreditLedger, type CreditBatchView } from '../../../services/points'

/** 低余额提醒阈值：与credit-balance-bar 默认值一致 */
const LOW_BALANCE_THRESHOLD = 20

interface LedgerRow {
    readonly id: number
    readonly direction: string
    readonly amount: number
    readonly balanceAfter: number
    readonly bizType: string
    readonly timeText: string
}

interface BatchRow extends CreditBatchView {
    readonly sourceText: string
    readonly expiresText: string
}

/** 后端时间字段转展示文本 */
function toTimeText(value: unknown): string {
    if (typeof value !== 'string' || value.length < 16) return ''
    return `${value.slice(0, 10)} ${value.slice(11, 16)}`
}

/** 批次来源到展示文案 */
const SOURCE_TEXT: Readonly<Record<string, string>> = {
    subscription_grant: '订阅发放', topup: '购买到账', trial: '体验赠送', compensation: '补偿发放',
}

/** 流水方向到展示文案 */
const DIRECTION_TEXT: Readonly<Record<string, string>> = {
    grant: '发放', topup: '购买', trial: '试用', compensation: '补偿',
    reserve: '预扣', debit: '消耗', refund: '退回', expire: '过期', adjust: '调整',
}

Page({
    data: {
        title: '点数中心',
        balance: 0,
        frozen: 0,
        isLowBalance: false,
        batchRows: [] as BatchRow[],
        hasExpiringSoon: false,
        rows: [] as LedgerRow[],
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
        await Promise.all([this.loadBalance(), this.loadBatches(), this.loadLedger(0)])
    },
    async loadBalance(): Promise<void> {
        try {
            const result = await getCreditBalance()
            this.setData({
                balance: result.balance,
                frozen: result.frozen,
                isLowBalance: result.balance < LOW_BALANCE_THRESHOLD,
            })
        } catch (error) {
            this.setData({ errorMessage: error instanceof Error ? error.message : '余额加载失败' })
        }
    },
    async loadBatches(): Promise<void> {
        try {
            const result = await listCreditBatches()
            this.setData({
                batchRows: result.items.map((item): BatchRow => ({
                    ...item,
                    sourceText: SOURCE_TEXT[item.source] ?? item.source,
                    expiresText: toTimeText(item.expiresAt).slice(0, 10),
                })),
                hasExpiringSoon: result.items.some((item): boolean => item.expiringSoon),
            })
        } catch (error) {
            this.setData({ errorMessage: error instanceof Error ? error.message : '批次加载失败' })
        }
    },
    async loadLedger(offset: number): Promise<void> {
        this.setData({ isLoading: true })
        try {
            const result = await listCreditLedger(20, offset)
            const rows = result.items.map((item): LedgerRow => ({
                id: item.id,
                direction: DIRECTION_TEXT[item.direction] ?? item.direction,
                amount: item.amount,
                balanceAfter: item.balanceAfter,
                bizType: item.bizType,
                timeText: toTimeText(item.createdAt),
            }))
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
        if (this.data.hasMore && !this.data.isLoading) void this.loadLedger(this.data.offset)
    },
    onRetry(): void {
        void this.reload()
    },
})
