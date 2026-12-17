/**
 * api 入口适配单元测试：覆盖伪 HTTP 事件透传、callFunction 域动作转换与非法入参回落。
 * 复用约定：直接调用共享 lib/entry 的纯函数，不启动 HTTP 服务、不访问环境变量。
 * 关键约束：非法 domain/action 不得被拼接进路径；payload 为空时 body 固定为 null。
 */
import { describe, expect, it } from 'vitest'
import { normalizeApiEvent } from '../../cloudfunctions/api/lib/entry'

describe('normalizeApiEvent', () => {
    it('已含 httpMethod 或 path 的 HTTP 事件原样透传', () => {
        const gatewayEvent = { httpMethod: 'GET', path: '/api/ping', headers: {}, queryString: {} }
        expect(normalizeApiEvent(gatewayEvent)).toBe(gatewayEvent)
        const pathOnly = { path: '/api/ping' }
        expect(normalizeApiEvent(pathOnly)).toBe(pathOnly)
    })

    it('callFunction 域动作入参转换为伪 HTTP POST 事件', () => {
        expect(normalizeApiEvent({ domain: 'family', action: 'bootstrap', payload: { childId: 'c1' } })).toEqual({
            httpMethod: 'POST',
            path: '/api/family/bootstrap',
            headers: { 'content-type': 'application/json' },
            body: '{"childId":"c1"}',
        })
        expect(normalizeApiEvent({ domain: 'point', action: 'list' })).toEqual({
            httpMethod: 'POST',
            path: '/api/point/list',
            headers: { 'content-type': 'application/json' },
            body: 'null',
        })
    })

    it('非法 domain、action 或非对象事件原样返回', () => {
        const unknownDomain = { domain: 'unknown', action: 'ping', payload: {} }
        expect(normalizeApiEvent(unknownDomain)).toBe(unknownDomain)
        const badAction = { domain: 'family', action: 'Bad/Action', payload: {} }
        expect(normalizeApiEvent(badAction)).toBe(badAction)
        expect(normalizeApiEvent(null)).toBeNull()
        expect(normalizeApiEvent('text')).toBe('text')
    })
})
