/**
 * api 云函数入口适配：把 wx.cloud.callFunction 入参统一为伪 HTTP 事件。
 * 复用约定：复用共享路由域白名单与字符串校验；已含 httpMethod/path 的网关事件原样透传。
 * 关键约束：只接受白名单路由域与合法 action 字符，非法入参原样返回交由入口按 404 处理；
 * 不读取环境变量，不信任请求体以外的未知字段。
 */
import { API_PREFIX, ROUTE_DOMAINS } from '@shared-types/constants'
import { isNonEmptyString } from '@shared-utils/format'

/** 路由域白名单集合：与共享常量保持一致 */
const ROUTE_DOMAIN_SET: ReadonlySet<string> = new Set(ROUTE_DOMAINS)

/** action 命名规范：小写字母开头，仅含小写字母、数字与连字符 */
const ACTION_PATTERN = /^[a-z][a-z0-9-]*$/u

/** 判断普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 判断是否已是网关/Web 直连的 HTTP 事件 */
function isHttpEvent(record: Record<string, unknown>): boolean {
    return typeof record['httpMethod'] === 'string' || typeof record['path'] === 'string'
}

/** 将 callFunction 入参归一为伪 HTTP 事件；非目标形态原样返回 */
export function normalizeApiEvent(event: unknown): unknown {
    if (!isRecord(event) || isHttpEvent(event)) {
        return event
    }
    const domain = event['domain']
    const action = event['action']
    if (
        !isNonEmptyString(domain)
        || !ROUTE_DOMAIN_SET.has(domain)
        || !isNonEmptyString(action)
        || !ACTION_PATTERN.test(action)
    ) {
        return event
    }
    const payload = event['payload']
    let body: string
    try {
        body = JSON.stringify(payload === undefined ? null : payload)
    } catch {
        return event
    }
    return {
        httpMethod: 'POST',
        path: `${API_PREFIX}/${domain}/${action}`,
        headers: { 'content-type': 'application/json' },
        body,
    }
}
