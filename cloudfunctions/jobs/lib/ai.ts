/**
 * jobs AI 封装：以官方 app.raw.ai() 构造 cloudbaseone/ai 服务，提供各长任务的结构化生成。
 * 复用约定：createAiServiceFromOfficial 提供 JSON 自愈、超时（60-120s）与模型回退；
 * 本模块只声明业务 prompt 与返回形状收窄，不持有连接、不读环境变量。
 * 关键约束：AI 模型未启用或调用失败时抛错，由 worker 走 fail RPC（重试≤2次+退点）；
 * 提示词不嵌入儿童个人信息以外的敏感字段；生成结果由 worker 落业务表。
 */
import { getApp } from './db'
import type { AI } from '@cloudbase/js-sdk/ai'
import type { AiService } from 'cloudbaseone/ai'

/** 长任务类型 */
export type AiTaskType = 'task_grade' | 'task_name' | 'task_question' | 'task_chat' | 'weekly_analyze' | 'weekly_chat' | 'quiz_generate' | 'quiz_grade' | 'preview_analyze' | 'note_evaluate' | 'library_hint' | 'library_paper'

/** AI 服务单例 */
let cachedService: AiService | null = null

/** 获取 AI 服务：惰性构造，避免纯模块加载时引入 SDK */
async function getAiService(): Promise<AiService> {
    if (cachedService === null) {
        const { createAiServiceFromOfficial } = await import('cloudbaseone/ai')
        const app = await getApp()
        const raw: unknown = app.raw
        if ((typeof raw !== 'object' && typeof raw !== 'function') || raw === null) {
            throw new Error('当前 SDK 未导出 AI 运行时')
        }
        const ai = Reflect.get(raw, 'ai')
        if (typeof ai !== 'function') {
            throw new Error('当前 SDK 不支持 AI 能力')
        }
        cachedService = createAiServiceFromOfficial(Reflect.apply(ai, raw, []) as AI)
    }
    return cachedService
}

/** 构造系统提示：要求严格 JSON */
function systemMessage(content: string): { readonly role: 'system'; readonly content: string } {
    return { role: 'system', content }
}

/** 构造用户提示 */
function userMessage(content: string): { readonly role: 'user'; readonly content: string } {
    return { role: 'user', content }
}

/** 依据任务类型生成结构化结果 */
export async function generateTaskResult<T = Record<string, unknown>>(
    taskType: AiTaskType,
    payload: Record<string, unknown>,
): Promise<T> {
    const service = await getAiService()
    const instruction = buildInstruction(taskType, payload)
    const result = await service.generateJson<T>({
        messages: [
            systemMessage('你是学习辅导助手。请仅输出合法 JSON，不要输出 Markdown 或解释。'),
            userMessage(instruction),
        ],
        temperature: 0.3,
    })
    return result.data
}

/** 依据任务类型构造提示词（导出供纯规则测试） */
export function buildInstruction(taskType: AiTaskType, payload: Record<string, unknown>): string {
    const content = typeof payload['content'] === 'string' ? payload['content'] : ''
    switch (taskType) {
        case 'task_grade':
            return `你是作文与读书笔记评分老师。请依据内容给出 A+、A、B、C、D、E 六个等级之一（字段 grade）与 0-100 的数值分（字段 score），并给出简短评语（字段 comment）。仅输出合法 JSON。内容：${content}`
        case 'task_name': {
            const subject = typeof payload['subject'] === 'string' ? payload['subject'] : '语文'
            return `你是作文与读书笔记起名助手。请依据内容为这份作业起一个不超过 20 字的标题，返回 JSON：{"title": "..."}。学科：${subject}。内容：${content}`
        }
        case 'task_question': {
            const subject = typeof payload['subject'] === 'string' ? payload['subject'] : '语文'
            const grade = typeof payload['grade'] === 'string' ? payload['grade'] : '五年级'
            const type = typeof payload['type'] === 'string' ? payload['type'] : 'composition'
            return `你是小学到初中学科出题老师。请依据学科、年级与作业类型出 1 道题并返回 JSON：{"stem": "题目", "hint": "简要思路"}。学科：${subject}，年级：${grade}，作业类型：${type}。参考内容：${content}`
        }
        case 'task_chat': {
            const history = Array.isArray(payload['history'])
                ? payload['history'].filter((item): item is string => typeof item === 'string').slice(-8).join('\n')
                : ''
            return `你是作业辅导助手，依据作业内容耐心答疑，可给出示范但先引导孩子思考。返回 JSON：{"reply": "..."}。作业内容：${content}。对话记录：${history}`
        }
        case 'weekly_analyze':
            return `你是周报分析老师。请依据学生周报内容生成鼓励性分析，返回 JSON：{"praise":"表扬与鼓励","difficulties":"针对困难的建议","goalSuggestions":"目标规划建议","evaluation":"总体评价"}。语气积极、具体、适合 3-15 岁儿童。周报内容：${content}`
        case 'weekly_chat': {
            const history = Array.isArray(payload['history'])
                ? payload['history'].filter((item): item is string => typeof item === 'string').slice(-8).join('\n')
                : ''
            return `你是周报辅导助手，依据周报内容耐心回应学生的追问。返回 JSON：{"reply":"..."}。周报内容：${content}。对话记录：${history}`
        }
        case 'quiz_generate':
            return `根据以下学习心得生成 20 道测验题（简答 10 道、单选与多选各至少 1 道，总分 100）。以 JSON 数组返回，每题含 id、type（single/multiple/short）、stem、options、score。学习心得：${content}`
        case 'quiz_grade': {
            const questions = Array.isArray(payload['questions']) ? payload['questions'] : []
            const answers = Array.isArray(payload['answers']) ? payload['answers'] : []
            const reference = typeof payload['content'] === 'string' ? payload['content'] : ''
            return `你是学习测验批改老师。请依据学习心得原文、每题题干、选项、分值与题型，逐题判断学生作答是否正确并给出得分（不得超过该题分值），最后汇总总分。仅输出合法 JSON：{"results":[{"questionId":"题号","correct":true或false,"earned":该题得分,"comment":"简短点评"}],"score":总分}。学习心得：${reference}。题目与分值：${JSON.stringify(questions)}。学生作答：${JSON.stringify(answers)}`
        }
        case 'preview_analyze':
            return `分析以下预习导学的完整度与改进建议，返回含 completeness(0-100)、highlights、suggestions 的 JSON。导学：${content}`
        case 'note_evaluate':
            return `评估以下费曼学习心得的完整度，返回含 completeness(0-100)、missing、corrections、suggestions 的 JSON。心得：${content}`
        case 'library_hint':
            return `为以下题目提供解题思路（不直接给答案），返回含 hint 的 JSON。题目：${content}`
        case 'library_paper':
            return `依据以下参考材料生成一份练习卷，返回含 questions 数组的 JSON。材料：${content}`
    }
}
