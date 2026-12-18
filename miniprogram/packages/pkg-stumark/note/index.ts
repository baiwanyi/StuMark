/**
 * 学习中心-学习心得页：填写费曼四问、入队 AI 评估，达标后提供测验入口。
 * 复用约定：保存经 services/learning 的 saveNote/requestNoteEvaluation，轮询复用 aiTaskPollingBehavior。
 * 关键约束：概括与举例必填、卡壳可空、记忆钩子选填；测验门槛（完整度≥80）由服务端裁决，前端仅据回写完整度显隐入口。
 */
import { waitForBootstrapped } from '../../../app'
import { startPolling, stopPolling } from '../../../behaviors/ai-task-polling'
import { confirmAiCost } from '../../../services/cost-confirm'
import {
    getNote, requestNoteEvaluation, saveNote, type NoteForm,
} from '../../../services/learning'
import { createRequestId } from '../../../utils/request-id'

/** 页面 query 参数 */
interface NoteQuery {
    readonly lessonId?: string
    readonly subject?: string
    readonly topic?: string
    readonly noteId?: string
}

/** 测验解锁门槛 */
const QUIZ_UNLOCK = 80

Page({
    data: {
        lessonId: 0,
        subject: '',
        topic: '',
        noteId: 0,
        form: { summary: '', example: '', stuckPoint: '', memoryHook: '' } as NoteForm,
        evaluation: null as unknown,
        completeness: 0,
        canQuiz: false,
        isSaving: false,
        taskState: { isPolling: false, message: '' },
    },
    async onLoad(query: NoteQuery): Promise<void> {
        await waitForBootstrapped()
        const lessonId = Number(query.lessonId ?? 0)
        if (!Number.isSafeInteger(lessonId) || lessonId <= 0) {
            wx.showToast({ title: '课程参数无效', icon: 'none' })
            return
        }
        this.setData({
            lessonId,
            subject: query.subject ?? '',
            topic: decodeURIComponent(query.topic ?? ''),
        })
        const noteId = Number(query.noteId ?? 0)
        if (noteId > 0) {
            await this.loadNote(noteId)
        }
    },
    async loadNote(noteId: number): Promise<void> {
        try {
            const result = await getNote(noteId)
            if (result.found && result.content !== null) {
                this.setData({
                    noteId,
                    form: result.content,
                    evaluation: result.evaluation,
                    completeness: result.completeness,
                    canQuiz: result.completeness >= QUIZ_UNLOCK,
                })
            }
        } catch {
            // 读取失败时保留空表单
        }
    },
    onSummaryInput(event: { readonly detail: { readonly value: string } }): void {
        this.setData({ 'form.summary': event.detail.value })
    },
    onExampleInput(event: { readonly detail: { readonly value: string } }): void {
        this.setData({ 'form.example': event.detail.value })
    },
    onStuckInput(event: { readonly detail: { readonly value: string } }): void {
        this.setData({ 'form.stuckPoint': event.detail.value })
    },
    onHookInput(event: { readonly detail: { readonly value: string } }): void {
        this.setData({ 'form.memoryHook': event.detail.value })
    },
    async onSave(): Promise<void> {
        const form = this.data.form
        if (form.summary.trim().length === 0 || form.example.trim().length === 0) {
            wx.showToast({ title: '概括与举例必须填写', icon: 'none' })
            return
        }
        this.setData({ isSaving: true })
        try {
            const saved = await saveNote(
                this.data.lessonId, this.data.subject, this.data.topic,
                form, this.data.evaluation, this.data.completeness,
            )
            if (!await confirmAiCost('note_evaluate', '心得评估')) {
                this.setData({ noteId: saved.noteId, isSaving: false })
                wx.showToast({ title: '心得已保存，未执行 AI 评估', icon: 'none' })
                return
            }
            const task = await requestNoteEvaluation(saved.noteId, createRequestId())
            this.setData({ noteId: saved.noteId, isSaving: false })
            if (!task.replayed && task.creditCost !== undefined && task.creditCost > 0) {
                wx.showToast({ title: `本次评估消耗 ${task.creditCost} 点`, icon: 'none' })
            }
            startPolling(this, task.taskId, {
                setTaskState: (state): void => this.setData({ taskState: state }),
                onDone: (result: unknown): void => {
                    this.setData({ evaluation: result })
                    void this.loadNote(saved.noteId)
                },
            })
        } catch (error) {
            this.setData({ isSaving: false })
            wx.showToast({ title: error instanceof Error ? error.message : '保存失败', icon: 'none' })
        }
    },
    async onStartQuiz(): Promise<void> {
        const { lessonId, noteId } = this.data
        if (!await confirmAiCost('note_quiz', '测验出题')) return
        wx.navigateTo({ url: `/packages/pkg-stumark/quiz/index?taskId=0&lessonId=${lessonId}&noteId=${noteId}` })
    },
    onUnload(): void {
        stopPolling(this)
    },
})
