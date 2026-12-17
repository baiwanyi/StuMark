/**
 * 题库-文档列表页：展示可用题库文档，支持按学科筛选并进入题目列表。
 * 复用约定：数据经 services/tools 的 listDocs/listItems；学科筛选值透传到题目列表。
 * 关键约束：仅展示题库元信息，不缓存题目正文与图片链接；只读浏览无需付费校验（由后端按套餐限制条数）。
 */
import { waitForBootstrapped } from '../../../../app'
import { listDocs, type LibraryDocView } from '../../../../services/tools'

Page({
    data: {
        docs: [] as LibraryDocView[],
        subjects: [] as string[],
        subjectIndex: -1,
        isLoading: false,
    },
    async onLoad(): Promise<void> {
        await waitForBootstrapped()
        await this.loadDocs()
    },
    async loadDocs(): Promise<void> {
        this.setData({ isLoading: true })
        try {
            const result = await listDocs()
            const subjectSet = new Set(result.items.map((doc) => doc.subject).filter((s) => s.length > 0))
            this.setData({
                docs: [...result.items],
                subjects: ['全部', ...Array.from(subjectSet)],
            })
        } catch {
            this.setData({ docs: [] })
        } finally {
            this.setData({ isLoading: false })
        }
    },
    onSubjectChange(event: { readonly detail: { readonly value: number } }): void {
        this.setData({ subjectIndex: event.detail.value })
    },
    onOpenDoc(event: { readonly currentTarget: { readonly dataset: { readonly docId: number; readonly subject: string } } }): void {
        const { docId, subject } = event.currentTarget.dataset
        wx.navigateTo({
            url: `/packages/pkg-tools/library/detail/index?docId=${docId}&subject=${encodeURIComponent(subject)}`,
        })
    },
})
