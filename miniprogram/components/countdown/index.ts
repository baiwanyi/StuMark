/**
 * 倒计时组件：根据截止时间戳展示剩余时长，供作业详情等页面复用。
 * 复用约定：父组件传入 endAt（毫秒时间戳）；组件每秒刷新，卸载时清理定时器。
 * 关键约束：不做时区与业务截止判定；到期后固定展示“已结束”并停止计时。
 */
interface CountdownData {
    readonly remainText: string
    readonly timerId: number
}

/** 格式化剩余时长（超过 1 小时显示时:分:秒） */
function formatRemain(remainMs: number): string {
    const totalSeconds = Math.max(0, Math.floor(remainMs / 1000))
    const hours = Math.floor(totalSeconds / 3600)
    const minutes = Math.floor((totalSeconds % 3600) / 60)
    const seconds = totalSeconds % 60
    const pad = (value: number): string => String(value).padStart(2, '0')
    return hours > 0 ? `${String(hours)}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`
}

Component({
    properties: {
        endAt: { type: Number, value: 0 },
    },
    data: { remainText: '', timerId: -1 } as CountdownData,
    lifetimes: {
        attached(): void {
            this.startTimer()
        },
        detached(): void {
            this.stopTimer()
        },
    },
    observers: {
        endAt(): void {
            this.startTimer()
        },
    },
    methods: {
        startTimer(): void {
            this.stopTimer()
            if (this.data.endAt <= 0) {
                this.setData({ remainText: '' })
                return
            }
            this.tick()
            const timerId = setInterval((): void => {
                this.tick()
            }, 1000)
            this.setData({ timerId })
        },
        stopTimer(): void {
            if (this.data.timerId !== -1) {
                clearInterval(this.data.timerId)
                this.setData({ timerId: -1 })
            }
        },
        tick(): void {
            const remainMs = this.data.endAt - Date.now()
            if (remainMs <= 0) {
                this.setData({ remainText: '已结束' })
                this.stopTimer()
                return
            }
            this.setData({ remainText: formatRemain(remainMs) })
        },
    },
})
