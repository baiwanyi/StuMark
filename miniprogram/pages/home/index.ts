/**
 * 首页看板：展示成长积分、AI 点数与学习中心/题库入口，并负责登录态守卫。
 * 复用约定：onShow 等待 app 的会话恢复Promise，无令牌则跳转 onboarding；数据经 services 层拉取。
 * 关键约束：页面不直接调用云函数；孩子视角不展示余额与付费入口；待办作业区复用 listTasks 结果展示最近 3 条。
 */
import { waitForBootstrapped } from '../../app'
import { activateActAs, consumeActAsExpired, ensureSelectedChild, getSelectedChildId, type ChildOption } from '../../services/child-scope'
import { getCreditBalance, getMonthSummary } from '../../services/points'
import { listTasks } from '../../services/task'
import { type TaskItem } from '../../shared/types/task'
import { can, getChildHint, getSession } from '../../store/session'
import { syncTabBar } from '../../utils/tab-bar'

/** 首页待办作业展示项 */
interface PendingTaskRow {
    readonly id: string
    readonly title: string
    readonly subject: string
    readonly statusText: string
}

/** 作业状态到展示文案：与作业列表页口径一致 */
const STATUS_TEXT: Readonly<Record<string, string>> = {
    pending: '待提交',
    submitted: '待评分',
}

/** 首页待办区最多展示条数 */
const PENDING_PREVIEW_LIMIT = 3

Page({
    data: {
        points: 0,
        creditBalance: 0,
        pendingTaskCount: 0,
        pendingTaskRows: [] as PendingTaskRow[],
        canViewCredit: false,
        childOptions: [] as ChildOption[],
        currentChildId: '',
        pinPrompt: { visible: false, childName: '', busy: false, errorMessage: '' },
        pendingChildId: 0,
    },
    async onShow(): Promise<void> {
        syncTabBar(this, 0)
        await waitForBootstrapped()
        if (getSession().accessToken === null) {
            const url = getChildHint() !== null ? '/pages/child-login/index' : '/pages/onboarding/index'
            wx.reLaunch({ url })
            return
        }
        this.setData({ canViewCredit: can('quota:view') })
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
            // 孩子列表加载失败不影响看板自身加载与服务端回落
        }
        await this.loadDashboard()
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
            await this.loadDashboard()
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
    async loadDashboard(): Promise<void> {
        const childId = getSelectedChildId()
        const [summary, credit, tasks] = await Promise.allSettled([
            getMonthSummary(undefined, childId),
            this.data.canViewCredit ? getCreditBalance() : Promise.resolve({ balance: 0, frozen: 0, version: 0 }),
            listTasks('', 100, 0, childId),
        ])
        if (summary.status === 'fulfilled') {
            this.setData({ points: summary.value.balance })
        }
        if (credit.status === 'fulfilled') {
            this.setData({ creditBalance: credit.value.balance })
        }
        if (tasks.status === 'fulfilled') {
            const pending = tasks.value.items.filter((item): boolean => item.status === 'pending' || item.status === 'submitted')
            const rows: PendingTaskRow[] = pending.slice(0, PENDING_PREVIEW_LIMIT).map((item: TaskItem): PendingTaskRow => ({
                id: String(item.id),
                title: item.title,
                subject: item.subject,
                statusText: STATUS_TEXT[item.status] ?? item.status,
            }))
            this.setData({ pendingTaskCount: pending.length, pendingTaskRows: rows })
        }
    },
    onOpenPendingTask(event: { readonly detail: { readonly taskId: string } }): void {
        const taskId = event.detail.taskId
        if (taskId.length === 0) return
        wx.navigateTo({ url: `/pages/task/detail/index?id=${taskId}` })
    },
    onOpenTasks(): void {
        wx.switchTab({ url: '/pages/task/list/index' })
    },
    onOpenPoints(): void {
        wx.navigateTo({ url: '/pages/points/index' })
    },
    onOpenAdmin(): void {
        wx.navigateTo({ url: '/packages/pkg-admin/children/index' })
    },
    onOpenLearning(): void {
        wx.navigateTo({ url: '/packages/pkg-stumark/lesson/list/index' })
    },
    onOpenLibrary(): void {
        wx.navigateTo({ url: '/packages/pkg-tools/library/list/index' })
    },
    onOpenWeekly(): void {
        wx.navigateTo({ url: '/packages/pkg-stumark/weekly/list/index' })
    },
})
