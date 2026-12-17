/**
 * 点数余额条：展示 AI 点数余额与低余额提示，供首页与点数中心复用。
 * 复用约定：父组件传入 balance / max / lowThreshold，组件内部计算进度与低余额状态。
 * 关键约束：只做展示，不触发扣点；负数余额按 0 展示。
 */
interface CreditBalanceBarData {
    readonly percent: number
    readonly isLow: boolean
}

Component({
    properties: {
        balance: { type: Number, value: 0 },
        max: { type: Number, value: 200 },
        lowThreshold: { type: Number, value: 20 },
    },
    data: { percent: 0, isLow: false } as CreditBalanceBarData,
    observers: {
        balance(balance: number): void {
            this.updateBar(balance, this.data.max, this.data.lowThreshold)
        },
        max(max: number): void {
            this.updateBar(this.data.balance, max, this.data.lowThreshold)
        },
        lowThreshold(lowThreshold: number): void {
            this.updateBar(this.data.balance, this.data.max, lowThreshold)
        },
    },
    methods: {
        updateBar(balance: number, max: number, lowThreshold: number): void {
            const safeBalance = Math.max(0, balance)
            const percent = max > 0 ? Math.min(100, Math.round((safeBalance / max) * 100)) : 0
            this.setData({ percent, isLow: safeBalance < lowThreshold })
        },
    },
})
