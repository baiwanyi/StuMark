/**
 * 作业列表页：加载当前 actAs 孩子的作业列表，按状态展示并跳转详情/新建。
 * 复用约定：数据经 services/task 的 listTasks 获取；状态文案在页面映射；tabBar 同步复用 utils/tab-bar。
 * 关键约束：页面不直接调用云函数；加载失败展示可重试的错误态；空列表使用 empty-state 引导创建。
 */
import { activateActAs, consumeActAsExpired, ensureSelectedChild, getSelectedChildId, type ChildOption } from '../../../services/child-scope'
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
        childOptions: [] as ChildOption[],
        currentChildId: '',
        pinPrompt: { visible: false, childName: '', busy: false, errorMessage: '' },
        pendingChildId: 0,
        isLoading: false,
        errorMessage: '',
    },
    async onShow(): Promise<void> {
        syncTabBar(this, 1)
        try {
            const options = await ensureSelectedChild()
            const selected = getSelectedChildId()
            this.setData({ childOptions: options, currentChildId: selected === undefined ? '' : String(selected) })
            if (consumeActAsExpired() && selected !== undefined) {
                const child = options.find((item): boolean => item.id === selected)
                if (child !== undefined) {
                    this.setData({
                        pendingChildId: child.id,
                        pinPrompt: { visible: true, childName: child.name, busy: false, errorMessage: '代操作已过期，请重新验证 PIN' },
                    })
                }
            }
        } catch {
            // 孩子列表加载失败不影响作业自身加载与服务端回落
        }
        await this.loadTasks()
    },
    onChildChange(event: { readonly detail: { readonly childId: string } }): void {
        const childId = Number(event.detail.childId)
        if (!Number.isSafeInteger(childId) || childId <= 0) return
        const child = this.data.childOptions.find((item): boolean => item.id === childId)
        if (child === undefined) return
        this.setData({
            pendingChildId: childId,
            pinPrompt: { visible: true, childName: child.name, busy: false, errorMessage: '' },
        })
    },
    onPinCancel(): void {
        this.setData({
            pendingChildId: 0,
            pinPrompt: { visible: false, childName: '', busy: false, errorMessage: '' },
        })
    },
    onPinInvalid(): void {
        this.setData({ pinPrompt: { ...this.data.pinPrompt, errorMessage: 'PIN 须为 6 位数字' } })
    },
    async onPinConfirm(event: { readonly detail: { readonly pin: string } }): Promise<void> {
        const childId = this.data.pendingChildId
        if (childId <= 0) return
        this.setData({ pinPrompt: { ...this.data.pinPrompt, busy: true, errorMessage: '' } })
        try {
            await activateActAs(childId, event.detail.pin, this.data.childOptions)
            const selected = getSelectedChildId()
            this.setData({
                currentChildId: selected === undefined ? '' : String(selected),
                pendingChildId: 0,
                pinPrompt: { visible: false, childName: '', busy: false, errorMessage: '' },
            })
            await this.loadTasks()
        } catch (error) {
            this.setData({
                pinPrompt: {
                    ...this.data.pinPrompt,
                    busy: false,
                    errorMessage: error instanceof Error ? error.message : '验证失败',
                },
            })
        }
    },
    async loadTasks(): Promise<void> {
        this.setData({ isLoading: true, errorMessage: '' })
        try {
            const result = await listTasks('', 100, 0, getSelectedChildId())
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
