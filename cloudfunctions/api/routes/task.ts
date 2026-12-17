/**
 * task 域路由：作业创建/列表/详情/提交、AI 评分请求与作业对话，均为 Bearer 鉴权端点。
 * 复用约定：守卫复用 middleware/auth，服务委托 services/task，响应经 lib/response 组装；
 * 字段逐项白名单读取，未知字段不透传。
 * 关键约束：写操作要求 requestId 幂等键；内容与类型在服务层严格校验；
 * 作业标识与请求标识在 handler 收窄为数字/字符串后再交给服务层。
 */
import { type RouteDefinition } from 'cloudbaseone/runtime/core'
import { type ApiPayload, type ApiScope, okResult, readBody, requireIdentity } from '../lib/response'
import { createAuthGuards } from '../middleware/auth'
import {
    addTaskMessage, createTask, getTask, listTaskMessages, listTasks,
    requestChat, requestGrade, requestName, requestQuestion, submitTask,
} from '../services/task'

/** 从请求体读取字符串 */
function readString(body: Record<string, unknown>, key: string): string {
    const value = body[key]
    return typeof value === 'string' ? value : ''
}

/** 从请求体读取数字 */
function readNumber(body: Record<string, unknown>, key: string): number {
    const value = body[key]
    return typeof value === 'number' ? value : 0
}

/** 创建作业 */
const createRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/task/create',
    guards: createAuthGuards('task/create', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const result = await createTask(requireIdentity(ctx.scope), {
            title: readString(body, 'title'),
            type: readString(body, 'type'),
            subject: readString(body, 'subject'),
        })
        return okResult(ctx.scope, result)
    },
}

/** 作业列表 */
const listRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/task/list',
    guards: createAuthGuards('task/list', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const result = await listTasks(
            requireIdentity(ctx.scope),
            body['status'],
            body['limit'],
            body['offset'],
            body['childId'],
        )
        return okResult(ctx.scope, result)
    },
}

/** 作业详情 */
const detailRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/task/get',
    guards: createAuthGuards('task/get', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const result = await getTask(requireIdentity(ctx.scope), readNumber(body, 'taskId'), body['childId'])
        return okResult(ctx.scope, result)
    },
}

/** 提交作业 */
const submitRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/task/submit',
    guards: createAuthGuards('task/submit', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const result = await submitTask(
            requireIdentity(ctx.scope),
            readNumber(body, 'taskId'),
            readString(body, 'content'),
            readString(body, 'requestId'),
        )
        return okResult(ctx.scope, result)
    },
}

/** 请求 AI 评分 */
const gradeRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/task/grade',
    guards: createAuthGuards('task/grade', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const result = await requestGrade(
            requireIdentity(ctx.scope),
            readNumber(body, 'taskId'),
            readString(body, 'requestId'),
        )
        return okResult(ctx.scope, result)
    },
}

/** 请求 AI 起名 */
const nameRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/task/name',
    guards: createAuthGuards('task/name', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const result = await requestName(
            requireIdentity(ctx.scope),
            readNumber(body, 'taskId'),
            readString(body, 'content'),
            readString(body, 'requestId'),
        )
        return okResult(ctx.scope, result)
    },
}

/** 请求 AI 出题 */
const questionRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/task/question',
    guards: createAuthGuards('task/question', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const result = await requestQuestion(
            requireIdentity(ctx.scope),
            readString(body, 'subject'),
            readString(body, 'grade'),
            readString(body, 'type'),
            readString(body, 'content'),
            readString(body, 'requestId'),
        )
        return okResult(ctx.scope, result)
    },
}

/** 请求 AI 对话回复 */
const chatRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/task/chat',
    guards: createAuthGuards('task/chat', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const result = await requestChat(
            requireIdentity(ctx.scope),
            readNumber(body, 'taskId'),
            readString(body, 'content'),
            readString(body, 'requestId'),
        )
        return okResult(ctx.scope, result)
    },
}

/** 追加对话消息 */
const messageAddRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/task/message-add',
    guards: createAuthGuards('task/message-add', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const role = readString(body, 'role') === 'assistant' ? 'assistant' : 'user'
        const result = await addTaskMessage(
            requireIdentity(ctx.scope),
            readNumber(body, 'taskId'),
            role,
            readString(body, 'content'),
        )
        return okResult(ctx.scope, result)
    },
}

/** 对话消息列表 */
const messagesRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/task/messages',
    guards: createAuthGuards('task/messages', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const result = await listTaskMessages(requireIdentity(ctx.scope), readNumber(body, 'taskId'), body['childId'])
        return okResult(ctx.scope, result)
    },
}

export const taskRoutes: readonly RouteDefinition<ApiScope, ApiPayload>[] = [
    createRoute,
    listRoute,
    detailRoute,
    submitRoute,
    gradeRoute,
    nameRoute,
    questionRoute,
    chatRoute,
    messageAddRoute,
    messagesRoute,
]
