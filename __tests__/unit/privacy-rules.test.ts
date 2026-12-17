/**
 * 隐私域纯规则单元测试：覆盖同意类型白名单与导出分组收窄。
 * 复用约定：只调用 services/privacy 的纯函数，不访问数据库、环境变量或 RPC。
 * 关键约束：未知同意类型拒绝；导出只保留白名单分组，非数组值按空数组处理。
 */
import { describe, expect, it } from 'vitest'
import { isSupportedConsentType, readExportGroups } from '../../cloudfunctions/api/services/privacy'

describe('同意类型白名单', () => {
    it('四种已定义类型均受支持', () => {
        expect(isSupportedConsentType('privacy_policy')).toBe(true)
        expect(isSupportedConsentType('children_rules')).toBe(true)
        expect(isSupportedConsentType('ai_processing')).toBe(true)
        expect(isSupportedConsentType('wechat_child_login')).toBe(true)
    })

    it('未知类型与空值不受支持', () => {
        expect(isSupportedConsentType('subscribe_message')).toBe(false)
        expect(isSupportedConsentType('')).toBe(false)
    })
})

describe('导出分组收窄', () => {
    it('只保留白名单键并过滤非数组值', () => {
        const groups = readExportGroups({
            family: [{ id: 1 }],
            members: 'invalid',
            secret: [{ token: 'x' }],
        })
        expect(groups['family']).toEqual([{ id: 1 }])
        expect(groups['members']).toEqual([])
        expect(groups['secret']).toBeUndefined()
        expect(groups['tasks']).toEqual([])
    })

    it('非对象输入返回空分组', () => {
        expect(readExportGroups(null)).toEqual({})
        expect(readExportGroups([])).toEqual({})
        expect(Object.keys(readExportGroups('data')).length).toBe(0)
    })
})
