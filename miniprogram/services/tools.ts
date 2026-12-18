/**
 * 题库工具服务：封装 library 域接口，供题库列表/详情与 AI 思路/出卷页面调用。
 * 复用约定：统一经 services/api 的 callApi，返回 DTO 与 shared/types/library 对齐；AI 操作返回 taskId 供轮询。
 * 关键约束：页面不直接拼 API 路径；前端只拿索引与元信息，题目正文与图片链接由后端短期签发，不在本地缓存。
 */
import { callApi } from './api'
import { type LibraryDocView, type LibraryItemView } from '../shared/types/library'

export type { LibraryDocView, LibraryItemView } from '../shared/types/library'

interface TaskResult {
    readonly taskId: number
    readonly replayed: boolean
    readonly creditCost?: number
    readonly cached?: boolean
    readonly hint?: unknown
}

/** 题库文档列表 */
export function listDocs(): Promise<{ readonly items: readonly LibraryDocView[] }> {
    return callApi('library', 'docs', {})
}

/** 题目列表 */
export function listItems(
    docId: number,
    subject: string,
    limit = 20,
    offset = 0,
): Promise<{ readonly total: number; readonly items: readonly LibraryItemView[] }> {
    return callApi('library', 'items', { docId, subject, limit, offset })
}

/** 请求 AI 思路 */
export function requestHint(itemId: number, requestId: string): Promise<TaskResult> {
    return callApi('library', 'hint', { itemId, requestId })
}

/** 请求 AI 出卷 */
export function requestPaper(docId: number, imageKeys: readonly string[], requestId: string): Promise<TaskResult> {
    return callApi('library', 'paper', { docId, imageKeys, requestId })
}
