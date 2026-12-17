/**
 * 家长中心-AI 用量：按功能汇总调用次数与 Token 消耗。
 * 复用约定：数据经 services/admin 的 listAiUsage；空态复用 empty-state。
 * 关键约束：用量为家庭维度汇总，由服务端过滤；前端不展示单点明细之外的敏感内容。
 */
import { waitForBootstrapped } from '../../../app'
import { listAiUsage, type AiUsage } from '../../../services/admin'

interface UsageView extends AiUsage {
    readonly projectText: string
}

/** 功能编码到展示文案 */
const PROJECT_TEXT: Readonly<Record<string, string>> = {
    task_grade: '作业评分', task_name: 'AI 起名', task_question: 'AI 出题',
    task_chat: '作业对话', weekly_analyze: '周报分析', note_evaluate: '心得评估',
    note_quiz: '智能测验', library_hint: '题库思路', library_paper: 'AI 出卷',
}

Page({
    data: {
        title: 'AI 用量',
        rows: [] as UsageView[],
        isLoading: false,
        errorMessage: '',
    },
    async onLoad(): Promise<void> {
        await waitForBootstrapped()
        await this.loadUsage()
    },
    async loadUsage(): Promise<void> {
        this.setData({ isLoading: true, errorMessage: '' })
        try {
            const result = await listAiUsage()
            this.setData({
                rows: result.items.map((item): UsageView => ({
                    ...item,
                    projectText: PROJECT_TEXT[item.project] ?? item.project,
                })),
            })
        } catch (error) {
            this.setData({ errorMessage: error instanceof Error ? error.message : '用量加载失败' })
        } finally {
            this.setData({ isLoading: false })
        }
    },
    onRetry(): void {
        void this.loadUsage()
    },
})
