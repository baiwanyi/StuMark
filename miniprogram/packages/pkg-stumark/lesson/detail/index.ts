/**
 * 学习中心-课程详情页：展示课程主题与预习/心得入口及各自完整度。
 * 复用约定：从 query 读取 lessonId/subject/topic，完整度经 services/learning 读取回填。
 * 关键约束：测验入口在心得页（保存心得拿到 noteId 后才可发起）；参数缺失时返回上一页；页面不直接调用云函数。
 */
import { waitForBootstrapped } from '../../../../app'
import { getPreview } from '../../../../services/learning'

/** 页面 query 参数 */
interface LessonQuery {
    readonly lessonId?: string
    readonly subject?: string
    readonly topic?: string
}

Page({
    data: {
        lessonId: 0,
        subject: '',
        topic: '',
        previewCompleteness: 0,
    },
    async onLoad(query: LessonQuery): Promise<void> {
        await waitForBootstrapped()
        const lessonId = Number(query.lessonId ?? 0)
        if (!Number.isSafeInteger(lessonId) || lessonId <= 0) {
            wx.showToast({ title: '课程参数无效', icon: 'none' })
            return
        }
        this.setData({
            lessonId,
            subject: query.subject ?? '',
            topic: query.topic ?? '',
        })
        await this.loadState(lessonId)
    },
    async loadState(lessonId: number): Promise<void> {
        try {
            const preview = await getPreview(lessonId)
            this.setData({ previewCompleteness: preview.completeness })
        } catch {
            // 完整度读取失败时保留 0，不阻断环节入口
        }
    },
    onOpenPreview(): void {
        wx.navigateTo({ url: `/packages/pkg-stumark/preview/index?lessonId=${this.data.lessonId}` })
    },
    onOpenNote(): void {
        const { lessonId, subject, topic } = this.data
        wx.navigateTo({
            url: `/packages/pkg-stumark/note/index?lessonId=${lessonId}&subject=${subject}&topic=${encodeURIComponent(topic)}`,
        })
    },
})
