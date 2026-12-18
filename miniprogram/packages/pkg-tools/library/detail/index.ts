/**
 * 题库-题目列表页：分页浏览题目索引，提供 AI 思路与 AI 出卷入口。
 * 复用约定：数据经 services/tools 的 listItems/requestHint/requestPaper；AI 任务轮询复用 aiTaskPollingBehavior。
 * 关键约束：只展示索引元信息，题目正文与图片链接由后端短期签发、不在本地缓存；写操作携带 requestId 幂等键；
 * AI 思路命中服务端缓存时直接展示、不消耗点数也不轮询。
 */
import { waitForBootstrapped } from '../../../../app'
import { startPolling, stopPolling } from '../../../../behaviors/ai-task-polling'
import { confirmAiCost } from '../../../../services/cost-confirm'
import { listItems, requestHint, requestPaper, type LibraryItemView } from '../../../../services/tools'
import { createRequestId } from '../../../../utils/request-id'

/** 页面 query 参数 */
interface DetailQuery {
    readonly docId?: string
    readonly subject?: string
}

Page({
    data: {
        docId: 0,
        subject: '',
        items: [] as LibraryItemView[],
        total: 0,
        offset: 0,
        pageSize: 20,
        hintResult: null as unknown,
        isLoading: false,
        taskState: { isPolling: false, message: '' },
    },
    async onLoad(query: DetailQuery): Promise<void> {
        await waitForBootstrapped()
        const docId = Number(query.docId ?? 0)
        if (!Number.isSafeInteger(docId) || docId <= 0) {
            wx.showToast({ title: '题库参数无效', icon: 'none' })
            return
        }
        this.setData({ docId, subject: decodeURIComponent(query.subject ?? '') })
        await this.loadItems(true)
    },
    async loadItems(reset: boolean): Promise<void> {
        const offset = reset ? 0 : this.data.offset + this.data.pageSize
        this.setData({ isLoading: true })
        try {
            const result = await listItems(this.data.docId, this.data.subject, this.data.pageSize, offset)
            const items: LibraryItemView[] = reset ? [...result.items] : [...this.data.items, ...result.items]
            this.setData({ items, total: result.total, offset })
        } catch (error) {
            wx.showToast({ title: error instanceof Error ? error.message : '加载失败', icon: 'none' })
        } finally {
            this.setData({ isLoading: false })
        }
    },
    onLoadMore(): void {
        if (this.data.offset + this.data.items.length < this.data.total) {
            void this.loadItems(false)
        }
    },
    onRequestHint(event: { readonly currentTarget: { readonly dataset: { readonly itemId: number } } }): void {
        const itemId = event.currentTarget.dataset.itemId
        void (async (): Promise<void> => {
            try {
                if (!await confirmAiCost('library_hint', '题目解析', '如本题已有缓存则不扣点。')) return
                const task = await requestHint(itemId, createRequestId())
                if (task.cached === true) {
                    this.setData({ hintResult: task.hint ?? null })
                    return
                }
                if (!task.replayed && task.creditCost !== undefined && task.creditCost > 0) {
                    wx.showToast({ title: `本次解析消耗 ${task.creditCost} 点`, icon: 'none' })
                }
                startPolling(this, task.taskId, {
                    setTaskState: (state): void => this.setData({ taskState: state }),
                    onDone: (result: unknown): void => this.setData({ hintResult: result }),
                })
            } catch (error) {
                wx.showToast({ title: error instanceof Error ? error.message : '请求失败', icon: 'none' })
            }
        })()
    },
    onRequestPaper(): void {
        void (async (): Promise<void> => {
            try {
                if (!await confirmAiCost('library_paper', '题库出卷')) return
                const task = await requestPaper(this.data.docId, [], createRequestId())
                if (!task.replayed && task.creditCost !== undefined && task.creditCost > 0) {
                    wx.showToast({ title: `本次出卷消耗 ${task.creditCost} 点`, icon: 'none' })
                }
                startPolling(this, task.taskId, {
                    setTaskState: (state): void => this.setData({ taskState: state }),
                    onDone: (): void => {
                        wx.showToast({ title: '试卷已生成', icon: 'success' })
                    },
                })
            } catch (error) {
                wx.showToast({ title: error instanceof Error ? error.message : '出卷失败', icon: 'none' })
            }
        })()
    },
    onUnload(): void {
        stopPolling(this)
    },
})
