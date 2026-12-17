/**
 * 学习中心-课程列表页：展示孩子课程及预习/心得/测验得分，支持新建课程。
 * 复用约定：数据经 services/learning 的 listLessons/upsertLesson，进入课程详情按 id 跳转。
 * 关键约束：学科从固定白名单选择；得分按 <80 红、80-89 绿、≥90 金着色；页面不直接调用云函数。
 */
import { getSelectedChildId } from '../../../../services/child-scope'
import { listLessons, upsertLesson, type LessonSummary } from '../../../../services/learning'

/** 学科选项 */
const SUBJECTS = [
    { value: 'chinese', label: '语文' },
    { value: 'math', label: '数学' },
    { value: 'english', label: '英语' },
    { value: 'science', label: '科学' },
    { value: 'other', label: '其他' },
] as const

/** 得分着色：按门槛返回样式类名 */
function scoreClass(score: number | null): string {
    if (score === null) return 'score-none'
    if (score >= 90) return 'score-gold'
    if (score >= 80) return 'score-green'
    return 'score-red'
}

interface CourseItem extends LessonSummary {
    readonly previewClass: string
    readonly noteClass: string
    readonly quizClass: string
}

Page({
    data: {
        lessons: [] as CourseItem[],
        isLoading: false,
        errorMessage: '',
        subjects: SUBJECTS,
        subjectIndex: 0,
        newTopic: '',
        showCreate: false,
    },
    onShow(): void {
        void this.loadLessons()
    },
    async loadLessons(): Promise<void> {
        this.setData({ isLoading: true, errorMessage: '' })
        try {
            const result = await listLessons(20, 0, getSelectedChildId())
            const lessons: CourseItem[] = result.items.map((item) => ({
                ...item,
                previewClass: scoreClass(item.previewScore),
                noteClass: scoreClass(item.noteScore),
                quizClass: scoreClass(item.quizScore),
            }))
            this.setData({ lessons })
        } catch (error) {
            this.setData({ errorMessage: error instanceof Error ? error.message : '课程加载失败' })
        } finally {
            this.setData({ isLoading: false })
        }
    },
    onSubjectChange(event: { readonly detail: { readonly value: number } }): void {
        this.setData({ subjectIndex: event.detail.value })
    },
    onTopicInput(event: { readonly detail: { readonly value: string } }): void {
        this.setData({ newTopic: event.detail.value })
    },
    onToggleCreate(): void {
        this.setData({ showCreate: !this.data.showCreate })
    },
    async onCreate(): Promise<void> {
        const topic = this.data.newTopic.trim()
        if (topic.length === 0) {
            wx.showToast({ title: '请填写主题', icon: 'none' })
            return
        }
        const subject = SUBJECTS[this.data.subjectIndex]?.value ?? 'other'
        this.setData({ isLoading: true })
        try {
            await upsertLesson(subject, topic)
            this.setData({ newTopic: '', showCreate: false })
            await this.loadLessons()
        } catch (error) {
            this.setData({ isLoading: false })
            wx.showToast({ title: error instanceof Error ? error.message : '创建失败', icon: 'none' })
        }
    },
    onOpenLesson(event: { readonly currentTarget: { readonly dataset: { readonly lessonId: number } } }): void {
        const lessonId = event.currentTarget.dataset.lessonId
        wx.navigateTo({ url: `/packages/pkg-stumark/lesson/detail/index?lessonId=${lessonId}` })
    },
})
