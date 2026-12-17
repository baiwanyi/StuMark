/**
 * 作业列表页：加载当前 actAs 孩子的作业列表，按状态展示并跳转详情/新建。
 * 复用约定：数据经 services/task 的 listTasks 获取；状态文案在页面映射；tabBar 同步复用 utils/tab-bar。
 * 关键约束：页面不直接调用云函数；加载失败展示可重试的错误态；空列表使用 empty-state 引导创建。
 */
import { listTasks } from '../../../services/task'
import { type TaskItem } from '../../../shared/types/task'
import { syncTabBar } from '../../../utils/tab-bar'

interface TaskSummaryItem {
    readonly id: string
    readonly title: string
    readonly subject: string
    readonly statusText: string
}

interface TaskSelectEvent {
    readonly detail: { readonly taskId: string }
}

/** 作业状态到展示文案 */
const STATUS_TEXT: Readonly<Record<string, string>> = {
    pending: '待提交',
    submitted: '待评分',
    graded: '已评分',
}

/** 把 DTO 转成列表展示项 */
function toViewItem(item: TaskItem): TaskSummaryItem {
    return {
        id: String(item.id),
        title: item.title,
        subject: item.subject,
        statusText: STATUS_TEXT[item.status] ?? item.status,
    }
}

Page({
    data: {
        tasks: [] as TaskSummaryItem[],
        isLoading: false,
        errorMessage: '',
    },
    onShow(): void {
        syncTabBar(this, 1)
        void this.loadTasks()
    },
    async loadTasks(): Promise<void> {
        this.setData({ isLoading: true, errorMessage: '' })
        try {
            const result = await listTasks('', 100, 0)
            this.setData({ tasks: result.items.map(toViewItem) })
        } catch (error) {
            this.setData({ errorMessage: error instanceof Error ? error.message : '作业加载失败' })
        } finally {
            this.setData({ isLoading: false })
        }
    },
    onCreateTask(): void {
        wx.navigateTo({ url: '/pages/task/edit/index' })
    },
    onTaskSelect(event: TaskSelectEvent): void {
        wx.navigateTo({ url: `/pages/task/detail/index?id=${event.detail.taskId}` })
    },
    onRetry(): void {
        void this.loadTasks()
    },
})
