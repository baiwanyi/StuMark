/**
 * library 域路由：题库文档/题目只读浏览与 AI 思路/出卷任务，均为 Bearer 鉴权。
 * 复用约定：守卫复用 middleware/auth，服务委托 services/library，响应经 lib/response 组装。
 * 关键约束：只读浏览不返回题目正文；AI 任务只入队，任务状态经 /ai/task-get 轮询。
 */
import { type RouteDefinition } from 'cloudbaseone/runtime/core'
import { type ApiPayload, type ApiScope, okResult, readBody, requireIdentity } from '../lib/response'
import { createAuthGuards } from '../middleware/auth'
import { getTask } from '../services/ai-task'
import { listDocs, listItems, requestHint, requestPaper } from '../services/library'
import { normalizePaging } from '../services/point'

/** 从请求体读取字符串 */
function readString(body: Record<string, unknown>, key: string): string {
    const value = body[key]
    return typeof value === 'string' ? value : ''
}

/** 题库文档列表 */
const docsRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/library/docs',
    guards: createAuthGuards('library/docs', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const result = await listDocs(requireIdentity(ctx.scope))
        return okResult(ctx.scope, result)
    },
}

/** 题目列表 */
const itemsRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/library/items',
    guards: createAuthGuards('library/items', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const paging = normalizePaging(body['limit'], body['offset'])
        const docId = body['docId']
        const result = await listItems(
            requireIdentity(ctx.scope),
            typeof docId === 'number' ? docId : 0,
            readString(body, 'subject'),
            paging.limit,
            paging.offset,
        )
        return okResult(ctx.scope, result)
    },
}

/** 请求 AI 思路 */
const hintRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/library/hint',
    guards: createAuthGuards('library/hint', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const itemId = body['itemId']
        const result = await requestHint(
            requireIdentity(ctx.scope),
            typeof itemId === 'number' ? itemId : 0,
            readString(body, 'requestId'),
        )
        return okResult(ctx.scope, result)
    },
}

/** 请求 AI 出卷 */
const paperRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/library/paper',
    guards: createAuthGuards('library/paper', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const docId = body['docId']
        const imageKeys = Array.isArray(body['imageKeys'])
            ? body['imageKeys'].filter((item): item is string => typeof item === 'string')
            : []
        const result = await requestPaper(requireIdentity(ctx.scope), {
            docId: typeof docId === 'number' ? docId : 0,
            imageKeys,
            requestId: readString(body, 'requestId'),
        })
        return okResult(ctx.scope, result)
    },
}

/** AI 任务状态查询（所有入队任务共用） */
const taskGetRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/ai/task-get',
    guards: createAuthGuards('ai/task-get', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const taskId = body['taskId']
        const result = await getTask(requireIdentity(ctx.scope), typeof taskId === 'number' ? taskId : 0)
        return okResult(ctx.scope, result)
    },
}

export const libraryRoutes: readonly RouteDefinition<ApiScope, ApiPayload>[] = [
    docsRoute,
    itemsRoute,
    hintRoute,
    paperRoute,
    taskGetRoute,
]
