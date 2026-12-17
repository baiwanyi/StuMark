/**
 * 内容安全纯函数单元测试：覆盖空白、占位、违规词与正常文本四类判定。
 * 复用约定：直接导入 api/lib/seccheck 的纯函数，不访问数据库、配置或网络。
 * 关键约束：断言非法内容不通过且给出原因，正常文本放行；不校验原文回显。
 */
import { describe, expect, it } from 'vitest'
import { ApiError } from '../../cloudfunctions/api/lib/errors'
import { assertTextSafe, checkTextSecurity } from '../../cloudfunctions/api/lib/seccheck'

describe('内容安全文本校验', () => {
    it('正常作业内容放行', () => {
        expect(checkTextSecurity('今天我完成了语文作业，学习了古诗。').passed).toBe(true)
    })

    it('过短与空白内容拒绝', () => {
        expect(checkTextSecurity('').passed).toBe(false)
        expect(checkTextSecurity('  ').passed).toBe(false)
        expect(checkTextSecurity('好').passed).toBe(false)
    })

    it('重复字符与超长内容拒绝', () => {
        expect(checkTextSecurity('哈哈哈哈哈哈').passed).toBe(false)
        expect(checkTextSecurity('学'.repeat(4001)).passed).toBe(false)
    })

    it('违规词内容拒绝并抛出 CONTENT_REJECTED', () => {
        const result = checkTextSecurity('这里包含赌博信息请处理')
        expect(result.passed).toBe(false)
        expect(() => assertTextSafe('这里包含赌博信息请处理')).toThrowError(ApiError)
        try {
            assertTextSafe('这里包含赌博信息请处理')
        } catch (error) {
            expect((error as ApiError).code).toBe('CONTENT_REJECTED')
        }
    })

    it('零宽字符视为空白', () => {
        expect(checkTextSecurity('\u200B\u200B').passed).toBe(false)
    })
})
