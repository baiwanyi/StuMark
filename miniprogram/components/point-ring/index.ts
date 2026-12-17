/**
 * 积分环组件：展示当前成长积分与等级进度，供首页与积分页复用。
 * 复用约定：父组件传入 points / max / label；进度百分比由组件内部计算。
 * 关键约束：只做展示，不修改积分；max 不大于 0 时进度固定为 0。
 */
interface PointRingData {
    readonly percent: number
}

Component({
    properties: {
        points: { type: Number, value: 0 },
        max: { type: Number, value: 100 },
        label: { type: String, value: '成长积分' },
    },
    data: { percent: 0 } as PointRingData,
    observers: {
        points(points: number): void {
            this.updatePercent(points, this.data.max)
        },
        max(max: number): void {
            this.updatePercent(this.data.points, max)
        },
    },
    methods: {
        updatePercent(points: number, max: number): void {
            const percent = max > 0 ? Math.min(100, Math.max(0, Math.round((points / max) * 100))) : 0
            this.setData({ percent })
        },
    },
})
