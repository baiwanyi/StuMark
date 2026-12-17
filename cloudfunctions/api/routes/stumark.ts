/**
 * stumark 域路由：课程、预习、心得、测验与 AI 任务，均为 Bearer 鉴权。
 * 复用约定：守卫复用 middleware/auth，服务委托 services/stumark，响应经 lib/response 组装；
 * 分页复用 point 服务的 normalizePaging。
 * 关键约束：测验限时与解锁门槛由服务层裁决；时间源取服务端；AI 出题/批改只入队不在此生成。
 */
import { type RouteDefinition } from 'cloudbaseone/runtime/core'
import { type ApiPayload, type ApiScope, okResult, readBody, requireIdentity } from '../lib/response'
import { createAuthGuards } from '../middleware/auth'
import { normalizePaging } from '../services/point'
import {
    getNote, getPreview, getQuiz, listLessons, requestNoteEvaluation, requestPreviewAnalysis,
    requestQuiz, saveNote, savePreview, submitQuiz, upsertLesson,
} from '../services/stumark'

/** 从请求体读取字符串 */
function readString(body: Record<string, unknown>, key: string): string {
    const value = body[key]
    return typeof value === 'string' ? value : ''
}

/** 从请求体读取数值 */
function readNumber(body: Record<string, unknown>, key: string): number {
    const value = body[key]
    return typeof value === 'number' ? value : 0
}

/** 课程创建/更新 */
const lessonUpsertRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/stumark/lesson-upsert',
    guards: createAuthGuards('stumark/lesson-upsert', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const result = await upsertLesson(requireIdentity(ctx.scope), {
            subject: readString(body, 'subject'),
            topic: readString(body, 'topic'),
        })
        return okResult(ctx.scope, result)
    },
}

/** 课程列表 */
const lessonListRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/stumark/lessons',
    guards: createAuthGuards('stumark/lessons', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const paging = normalizePaging(body['limit'], body['offset'])
        const result = await listLessons(requireIdentity(ctx.scope), paging.limit, paging.offset, body['childId'])
        return okResult(ctx.scope, result)
    },
}

/** 保存预习 */
const previewSaveRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/stumark/preview-save',
    guards: createAuthGuards('stumark/preview-save', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const result = await savePreview(requireIdentity(ctx.scope), {
            lessonId: readNumber(body, 'lessonId'),
            content: body['content'] ?? {},
            analysis: body['analysis'] ?? null,
            completeness: readNumber(body, 'completeness'),
        })
        return okResult(ctx.scope, result)
    },
}

/** 预习详情 */
const previewGetRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/stumark/preview-get',
    guards: createAuthGuards('stumark/preview-get', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const result = await getPreview(requireIdentity(ctx.scope), readNumber(body, 'lessonId'))
        return okResult(ctx.scope, result)
    },
}

/** 保存学习心得 */
const noteSaveRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/stumark/note-save',
    guards: createAuthGuards('stumark/note-save', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const result = await saveNote(requireIdentity(ctx.scope), {
            lessonId: readNumber(body, 'lessonId'),
            subject: readString(body, 'subject'),
            topic: readString(body, 'topic'),
            content: body['content'] ?? {},
            evaluation: body['evaluation'] ?? null,
            completeness: readNumber(body, 'completeness'),
        })
        return okResult(ctx.scope, result)
    },
}

/** 心得详情 */
const noteGetRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/stumark/note-get',
    guards: createAuthGuards('stumark/note-get', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const result = await getNote(requireIdentity(ctx.scope), readNumber(body, 'noteId'))
        return okResult(ctx.scope, result)
    },
}

/** 请求预习 AI 分析 */
const previewAnalyzeRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/stumark/preview-analyze',
    guards: createAuthGuards('stumark/preview-analyze', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const result = await requestPreviewAnalysis(
            requireIdentity(ctx.scope),
            readNumber(body, 'lessonId'),
            readString(body, 'requestId'),
        )
        return okResult(ctx.scope, result)
    },
}

/** 请求心得 AI 评估 */
const noteEvaluateRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/stumark/note-evaluate',
    guards: createAuthGuards('stumark/note-evaluate', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const result = await requestNoteEvaluation(
            requireIdentity(ctx.scope),
            readNumber(body, 'noteId'),
            readString(body, 'requestId'),
        )
        return okResult(ctx.scope, result)
    },
}

/** 请求测验出题 */
const quizRequestRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/stumark/quiz-request',
    guards: createAuthGuards('stumark/quiz-request', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const result = await requestQuiz(requireIdentity(ctx.scope), {
            lessonId: readNumber(body, 'lessonId'),
            noteId: readNumber(body, 'noteId'),
            requestId: readString(body, 'requestId'),
        })
        return okResult(ctx.scope, result)
    },
}

/** 提交测验 */
const quizSubmitRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/stumark/quiz-submit',
    guards: createAuthGuards('stumark/quiz-submit', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const result = await submitQuiz(
            requireIdentity(ctx.scope),
            readNumber(body, 'quizId'),
            body['answers'] ?? [],
        )
        return okResult(ctx.scope, result)
    },
}

/** 测验详情 */
const quizGetRoute: RouteDefinition<ApiScope, ApiPayload> = {
    method: '*',
    path: '/stumark/quiz-get',
    guards: createAuthGuards('stumark/quiz-get', ['POST']),
    handler: async (ctx): Promise<ReturnType<typeof okResult>> => {
        const body = readBody(ctx)
        const result = await getQuiz(requireIdentity(ctx.scope), readNumber(body, 'quizId'))
        return okResult(ctx.scope, result)
    },
}

export const stumarkRoutes: readonly RouteDefinition<ApiScope, ApiPayload>[] = [
    lessonUpsertRoute,
    lessonListRoute,
    previewSaveRoute,
    previewGetRoute,
    noteSaveRoute,
    noteGetRoute,
    previewAnalyzeRoute,
    noteEvaluateRoute,
    quizRequestRoute,
    quizSubmitRoute,
    quizGetRoute,
]
