/**
 * library 域服务：题库文档与题目只读浏览、AI 思路/出卷任务入队。
 * 复用约定：题库索引经 cb_library_* RPC 读取并白名单收窄；AI 思路/出卷属扣点长任务，入队由 worker 处理；
 * 令牌版本二次校验复用 family 服务。
 * 关键约束：只读浏览不返回正文与长期图片链接；非专业版试看条数由套餐判定，当前仅限制上限；
 * AI 思路的缓存命中点数为 0 由 worker 依据题目 answerHint 判定，本服务不重复扣点。
 */

import { assertIdentityCurrent } from './family'
import { ApiError } from '../lib/errors'
import { callRpcObject, readBool, readInt, readObjectArray } from '../lib/rpc'
import { type IdentityScope, resolveActiveChildId } from '../lib/scope'

/** 题库文档 DTO */
export interface LibraryDocDto {
    readonly id: number
    readonly title: string
    readonly subject: string
    readonly version: number
}

/** 题库题目 DTO */
export interface LibraryItemDto {
    readonly id: number
    readonly docId: number
    readonly title: string
    readonly subject: string
    readonly difficulty: string
    readonly tags: unknown
    readonly hasImages: boolean
}

/** 查询题库文档列表 */
export async function listDocs(identity: IdentityScope): Promise<{ readonly items: readonly LibraryDocDto[] }> {
    await assertIdentityCurrent(identity)
    const data = await callRpcObject('cb_library_docs', { p_family_id: identity.familyId })
    const items = readObjectArray(data['items']).map((item): LibraryDocDto => ({
        id: readInt(item['id']) ?? 0,
        title: typeof item['title'] === 'string' ? item['title'] : '',
        subject: typeof item['subject'] === 'string' ? item['subject'] : '',
        version: readInt(item['version']) ?? 1,
    }))
    return { items }
}

/** 查询题目列表：试看上限由套餐判定，当前按传入 limit 钳制 */
export async function listItems(
    identity: IdentityScope,
    docId: number,
    subject: string,
    limit: number,
    offset: number,
): Promise<{ readonly total: number; readonly items: readonly LibraryItemDto[] }> {
    await assertIdentityCurrent(identity)
    const data = await callRpcObject('cb_library_items', {
        p_family_id: identity.familyId,
        p_doc_id: Number.isSafeInteger(docId) && docId > 0 ? docId : 0,
        p_subject: typeof subject === 'string' ? subject.slice(0, 32) : '',
        p_limit: Math.min(100, Math.max(1, limit)),
        p_offset: Math.max(0, offset),
    })
    const items = readObjectArray(data['items']).map((item): LibraryItemDto => ({
        id: readInt(item['id']) ?? 0,
        docId: readInt(item['docId']) ?? 0,
        title: typeof item['title'] === 'string' ? item['title'] : '',
        subject: typeof item['subject'] === 'string' ? item['subject'] : '',
        difficulty: typeof item['difficulty'] === 'string' ? item['difficulty'] : 'medium',
        tags: item['tags'] ?? [],
        hasImages: item['hasImages'] === true,
    }))
    return { total: readInt(data['total']) ?? items.length, items }
}

/** 请求 AI 思路：入队长任务 */
export async function requestHint(
    identity: IdentityScope,
    itemId: number,
    requestId: string,
): Promise<{ readonly taskId: number; readonly replayed: boolean }> {
    await assertIdentityCurrent(identity)
    if (!Number.isSafeInteger(itemId) || itemId <= 0) {
        throw new ApiError('VALIDATION_FAILED', '题目标识无效')
    }
    const data = await callRpcObject('cb_ai_task_enqueue', {
        p_family_id: identity.familyId,
        p_child_id: resolveActiveChildId(identity),
        p_task_type: 'library_hint',
        p_payload: { itemId },
        p_idempotency_key: `library-hint:${identity.familyId}:${itemId}:${requestId}`,
    })
    return { taskId: readInt(data['taskId']) ?? 0, replayed: readBool(data['replayed']) }
}

/** 请求 AI 出卷：入队长任务，最多 9 张图片 */
export async function requestPaper(
    identity: IdentityScope,
    input: { readonly docId: number; readonly imageKeys: readonly string[]; readonly requestId: string },
): Promise<{ readonly taskId: number; readonly replayed: boolean }> {
    await assertIdentityCurrent(identity)
    if (!Number.isSafeInteger(input.docId) || input.docId <= 0) {
        throw new ApiError('VALIDATION_FAILED', '题库文档标识无效')
    }
    if (!Array.isArray(input.imageKeys) || input.imageKeys.length > 9) {
        throw new ApiError('VALIDATION_FAILED', '参考图片最多 9 张')
    }
    const data = await callRpcObject('cb_ai_task_enqueue', {
        p_family_id: identity.familyId,
        p_child_id: resolveActiveChildId(identity),
        p_task_type: 'library_paper',
        p_payload: { docId: input.docId, imageKeys: input.imageKeys },
        p_idempotency_key: `library-paper:${identity.familyId}:${input.docId}:${input.requestId}`,
    })
    return { taskId: readInt(data['taskId']) ?? 0, replayed: readBool(data['replayed']) }
}
