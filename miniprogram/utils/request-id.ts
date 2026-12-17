/**
 * 请求标识生成：为每次云函数调用生成 UUID 形态的 requestId，用于幂等与日志追踪。
 * 复用约定：services/api 每次调用生成一次并透传到伪 HTTP 事件头，页面无需自行生成。
 * 关键约束：仅用于客户端请求关联，不承担安全令牌或密码学随机数用途。
 */

/** 生成 UUID v4 形态的请求 ID */
export function createRequestId(): string {
    const template = 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'
    return template.replace(/[xy]/gu, (char: string): string => {
        const random = Math.floor(Math.random() * 16)
        const value = char === 'x' ? random : (random % 4) + 8
        return value.toString(16)
    })
}
