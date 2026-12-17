/**
 * weekly 域路由：周报保存/列表/详情、对话消息、AI 分析与对话任务，均为 Bearer 鉴权。
 * 复用约定：守卫复用 middleware/auth，服务委托 services/weekly，响应经 lib/response 组装；
 * 周报表单在 handler 内白名单读取后交给服务层校验。
 * 关键约束：目标孩子由 actAs 决定；分页与年/周参数白名单收窄；AI 分析只入队不在此生成。
 */
import { type WeeklyForm, type SmartGoal } from '@shared-types/weekly'
import { type RouteDefinition } from 'cloudbaseone/runtime/core'
import { type ApiPayload, type ApiScope, okResult, readBody, requireIdentity } from '../lib/response'
import { createAuthGuards } from '../middleware/auth'
import { normalizePaging } from '../services/point'
import { addMessage, getReport, listMessages, listReports, requestAnalysis, requestChat, upsertReport } from '../services/weekly'

/** 从请求体读取字符串 */
function readString(body: Record<string, unknown>, key: string): string {
    const value = body[key]
    return typeof value === 'string' ? value : ''
}

/** 从请求体读取周报表单（白名单字段） */
function readForm(body: Record<string, unknown>): WeeklyForm {
    const rawSmart = body['smartGoal']
    const smart: Record<string, unknown> = typeof rawSmart === 'object' && rawSmart !== null && !Array.isArray(rawSmart)
        ? rawSmart as Record<string, unknown>
        : {}
    const smartGoal: SmartGoal = {
        specific: readString(smart, 'specific'),
        measurable: readString(smart, 'measurable'),
        achievable: readString(smart, 'achievable'),
        relevant: readString(smart, 'relevant'),
        timeBound: readString(smart, 'timeBound'),
    }
    return {
        learned: readString(body, 'learned'),
        problems: readString(body, 'problems'),
        weakPoints: readString(body, 'weakPoints'),
        achievements: readString(body, 'achievements'),
        improvement: readString(body, 'improvement'),
        smartGoal,
    }
}

/** 保存周报 */
const upsertRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/weekly/save',
    guards: createAuthGuards('weekly/save', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const year = body['year']
        const week = body['weekNumber']
        const result = await upsertReport(requireIdentity(ctx.scope), {
            year: typeof year === 'number' ? year : 0,
            weekNumber: typeof week === 'number' ? week : 0,
            form: readForm(body),
            requestId: readString(body, 'requestId'),
        })
        return okResult(ctx.scope, result)
    },
}

/** 周报列表 */
const listRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/weekly/list',
    guards: createAuthGuards('weekly/list', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const paging = normalizePaging(body['limit'], body['offset'])
        const year = body['year']
        const result = await listReports(requireIdentity(ctx.scope),
            typeof year === 'number' ? year : 0, paging.limit, paging.offset, body['childId'])
        return okResult(ctx.scope, result)
    },
}

/** 周报详情 */
const getRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/weekly/get',
    guards: createAuthGuards('weekly/get', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const reportId = body['reportId']
        const result = await getReport(requireIdentity(ctx.scope), typeof reportId === 'number' ? reportId : 0)
        return okResult(ctx.scope, result)
    },
}

/** 周报对话消息列表 */
const messagesRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/weekly/messages',
    guards: createAuthGuards('weekly/messages', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const reportId = body['reportId']
        const result = await listMessages(requireIdentity(ctx.scope), typeof reportId === 'number' ? reportId : 0)
        return okResult(ctx.scope, result)
    },
}

/** 追加对话消息 */
const messageAddRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/weekly/message-add',
    guards: createAuthGuards('weekly/message-add', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const reportId = body['reportId']
        const result = await addMessage(
            requireIdentity(ctx.scope),
            typeof reportId === 'number' ? reportId : 0,
            'user',
            readString(body, 'content'),
        )
        return okResult(ctx.scope, result)
    },
}

/** 请求 AI 分析 */
const analyzeRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/weekly/analyze',
    guards: createAuthGuards('weekly/analyze', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const reportId = body['reportId']
        const result = await requestAnalysis(
            requireIdentity(ctx.scope),
            typeof reportId === 'number' ? reportId : 0,
            readString(body, 'requestId'),
        )
        return okResult(ctx.scope, result)
    },
}

/** 请求 AI 对话回复：入队 weekly_chat，回复由 worker 回写 */
const chatRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/weekly/chat',
    guards: createAuthGuards('weekly/chat', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const reportId = body['reportId']
        const result = await requestChat(
            requireIdentity(ctx.scope),
            typeof reportId === 'number' ? reportId : 0,
            readString(body, 'content'),
            readString(body, 'requestId'),
        )
        return okResult(ctx.scope, result)
    },
}

export const weeklyRoutes: readonly RouteDefinition<ApiScope, ApiPayload>[] = [
    upsertRoute,
    listRoute,
    getRoute,
    messagesRoute,
    messageAddRoute,
    analyzeRoute,
    chatRoute,
]
