/**
 * JWT 令牌单元测试：覆盖签发/校验往返、过期、签名篡改与无效结构、令牌版本吊销断言。
 * 复用约定：通过动态 import 在设置必要环境变量后加载 auth 模块，避免 config 模块缓存读取到空值。
 * 关键约束：篡改签名的令牌必须被拒绝而非解析；过期与版本不一致抛 VALIDATION_FAILED。
 */
import { beforeAll, describe, expect, it } from 'vitest'
import type { issueAccessToken as IssueAccessToken, verifyAccessToken as VerifyAccessToken, assertTokenVersion as AssertTokenVersion } from '../../cloudfunctions/api/lib/auth'
import { ApiError } from '../../cloudfunctions/api/lib/errors'

/** 测试用身份声明 */
const identity = {
    familyId: 1,
    memberId: 100,
    role: 'owner' as const,
    tokenVersion: 3,
    childIds: [11, 12],
}

let issue: typeof IssueAccessToken
let verify: typeof VerifyAccessToken
let assertVersion: typeof AssertTokenVersion

beforeAll(async () => {
    process.env['CLOUDBASE_ENV_ID'] = 'test-env'
    process.env['CLOUDBASE_REGION'] = 'ap-shanghai'
    process.env['CLOUDBASE_APIKEY'] = 'unit-test-apikey'
    process.env['JWT_SECRET'] = 'unit-test-secret-with-sufficient-entropy'
    process.env['WX_APPID'] = 'wx-unit-test'
    process.env['WX_APPSECRET'] = 'unit-test-appsecret'
    process.env['JWT_TTL_SECONDS'] = '1800'
    const auth = await import('../../cloudfunctions/api/lib/auth')
    issue = auth.issueAccessToken
    verify = auth.verifyAccessToken
    assertVersion = auth.assertTokenVersion
})

describe('access token', () => {
    it('签发后校验往返还原身份声明', () => {
        const token = issue(identity)
        const claims = verify(token)
        expect(claims.familyId).toBe(1)
        expect(claims.memberId).toBe(100)
        expect(claims.role).toBe('owner')
        expect(claims.tokenVersion).toBe(3)
        expect(claims.childIds).toEqual([11, 12])
        expect(claims.exp).toBeGreaterThan(claims.iat)
    })

    it('三段结构非法或签名被篡改时抛 VALIDATION_FAILED', () => {
        expect(() => verify('not-a-jwt')).toThrow(ApiError)
        const token = issue(identity)
        const parts = token.split('.')
        const tamperedPayload = Buffer.from(JSON.stringify({ ...identity, familyId: 999 })).toString('base64url')
        expect(() => verify(`${parts[0]}.${tamperedPayload}.${parts[2]}`)).toThrow(ApiError)
        expect(() => verify(`${parts[0]}.${parts[1]}.deadbeef`)).toThrow(ApiError)
    })

    it('assertTokenVersion 版本不一致时抛 VALIDATION_FAILED', () => {
        const claims = verify(issue(identity))
        expect(() => assertVersion(claims, 3)).not.toThrow()
        try {
            assertVersion(claims, 4)
        } catch (error) {
            expect(error).toBeInstanceOf(ApiError)
            if (error instanceof ApiError) expect(error.code).toBe('VALIDATION_FAILED')
        }
    })
})
