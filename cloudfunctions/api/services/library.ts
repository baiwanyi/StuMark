/**
 * library 域服务：题库文档与题目只读浏览、AI 思路/出卷任务入队。
 * 复用约定：题库索引经 cb_library_* RPC 读取并白名单收窄；AI 思路/出卷经 paid-ai-task 预扣入队，由 worker 结算；
 * 令牌版本二次校验复用 family 服务。
 * 关键约束：只读浏览不返回正文与长期图片链接；非专业版试看条数由套餐判定，当前仅限制上限；
 * AI 思路命中已缓存的 answerHint 时免扣直接返回，未命中才按价目预扣入队，失败由 worker 退点并写回缓存。
 */

import { assertIdentityCurrent } from './family'
import { enqueuePaidAiTask, readPrice } from './paid-ai-task'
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

/** 判断缓存的思路结果是否有效：对象且含非空 hint 字段 */
export function isValidCachedHint(value: unknown): boolean {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
    const hint = (value as Record<string, unknown>)['hint']
    return typeof hint === 'string' ? hint.trim().length > 0 : Array.isArray(hint) && hint.length > 0
}

/** 请求 AI 思路：命中缓存直接返回免扣，否则预扣入队长任务 */
export async function requestHint(
    identity: IdentityScope,
    itemId: number,
    requestId: string,
): Promise<{ readonly taskId: number; readonly replayed: boolean; readonly creditCost: number; readonly cached: boolean; readonly hint: unknown }> {
    await assertIdentityCurrent(identity)
    if (!Number.isSafeInteger(itemId) || itemId <= 0) {
        throw new ApiError('VALIDATION_FAILED', '题目标识无效')
    }
    const detail = await callRpcObject('cb_library_item_get', {
        p_family_id: identity.familyId,
        p_item_id: itemId,
    })
    if (!readBool(detail['found'])) {
        throw new ApiError('NOT_FOUND', '题目不存在')
    }
    const cachedHint = detail['answerHint']
    if (isValidCachedHint(cachedHint)) {
        return { taskId: 0, replayed: false, creditCost: 0, cached: true, hint: cachedHint }
    }
    const childId = resolveActiveChildId(identity)
    const creditCost = await readPrice('library_hint', 10)
    const enqueued = await enqueuePaidAiTask({
        identity,
        childId,
        taskType: 'library_hint',
        actionCode: 'library_hint',
        bizId: `${itemId}:${requestId}`,
        creditCost,
        payload: { itemId, childId, creditCost },
    })
    return { ...enqueued, creditCost, cached: false, hint: null }
}

/** 请求 AI 出卷：入队长任务，最多 9 张图片 */
export async function requestPaper(
    identity: IdentityScope,
    input: { readonly docId: number; readonly imageKeys: readonly string[]; readonly requestId: string },
): Promise<{ readonly taskId: number; readonly replayed: boolean; readonly creditCost: number }> {
    await assertIdentityCurrent(identity)
    if (!Number.isSafeInteger(input.docId) || input.docId <= 0) {
        throw new ApiError('VALIDATION_FAILED', '题库文档标识无效')
    }
    if (!Array.isArray(input.imageKeys) || input.imageKeys.length > 9) {
        throw new ApiError('VALIDATION_FAILED', '参考图片最多 9 张')
    }
    const childId = resolveActiveChildId(identity)
    const creditCost = await readPrice('library_paper', 60)
    const enqueued = await enqueuePaidAiTask({
        identity,
        childId,
        taskType: 'library_paper',
        actionCode: 'library_paper',
        bizId: `${input.docId}:${input.requestId}`,
        creditCost,
        payload: { docId: input.docId, imageKeys: input.imageKeys, childId, creditCost },
    })
    return { ...enqueued, creditCost }
}
