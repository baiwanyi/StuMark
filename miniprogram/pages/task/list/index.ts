/**
 * 作业列表页：展示孩子作业列表与新建入口，当前为框架骨架（空列表 + 空态）。
 * 复用约定：tab 页 onShow 同步自定义 tabBar 选中态；列表数据后续经 services 层获取。
 * 关键约束：页面不直接调用云函数；空态按钮跳转作业编辑页。
 */
import { syncTabBar } from '../../../utils/tab-bar'

interface TaskSummaryItem {
    readonly id: string
    readonly title: string
    readonly subject: string
    readonly statusText: string
}

interface TaskSelectEvent {
    readonly detail: {
        readonly taskId: string
    }
}

Page({
    data: {
        tasks: [] as TaskSummaryItem[],
    },
    onShow(): void {
        syncTabBar(this, 1)
    },
    onCreateTask(): void {
        wx.navigateTo({ url: '/pages/task/edit/index' })
    },
    onTaskSelect(event: TaskSelectEvent): void {
        wx.navigateTo({ url: `/pages/task/detail/index?id=${event.detail.taskId}` })
    },
})
