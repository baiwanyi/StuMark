/**
 * 跨端业务常量：API 前缀与路由域清单等与双端对齐相关的稳定字面量。
 * 复用约定：小程序请求路径与云函数入口校验共用本文件，避免多处散落字符串。
 * 关键约束：路由域新增时必须同步云函数路由与 services；不要在常量中放环境相关取值或密钥。
 */

/** 业务 API 统一前缀（云函数 api 的 pathPrefix） */
export const API_PREFIX = '/api'

/** 路由域白名单：小程序 domain 与云函数 /api/<domain> 一一对应 */
export const ROUTE_DOMAINS = [
    'auth',
    'family',
    'task',
    'point',
    'exchange',
    'quota',
    'billing',
    'admin',
    'privacy',
    'pay',
    'stumark',
    'weekly',
    'library',
    'ai',
    'chat',
] as const

/** 路由域类型 */
export type RouteDomain = (typeof ROUTE_DOMAINS)[number]
