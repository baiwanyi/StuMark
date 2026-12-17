/**
 * 作业详情页：展示作业摘要、倒计时与提交入口的页面骨架，评分链路在 S3 接入。
 * 复用约定：页面参数读取作业 id；展示复用 task-card 与 countdown 组件。
 * 关键约束：id 为空时仍渲染骨架提示；页面不直接请求云函数。
 */
Page({
    data: {
        taskId: '',
        endAt: 0,
    },
    onLoad(query: Record<string, string | undefined>): void {
        this.setData({ taskId: query['id'] ?? '' })
    },
    onBackToList(): void {
        wx.switchTab({ url: '/pages/task/list/index' })
    },
})
