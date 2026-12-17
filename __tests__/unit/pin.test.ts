/**
 * 孩子 PIN 纯规则测试：覆盖 6 位格式校验、scrypt 哈希往返与篡改拒绝。
 * 复用约定：只调用 api/lib/pin 的纯函数，不访问数据库、环境变量或 RPC。
 * 关键约束：仅接受 6 位数字；哈希串为 salt:hash 且盐随机（同 PIN 两次哈希不同）；错误 PIN 与畸形哈希串一律拒绝。
 */
import { describe, expect, it } from 'vitest'
import { hashPin, isValidPin, verifyPin } from '../../cloudfunctions/api/lib/pin'

describe('PIN 格式校验', () => {
    it('只接受 6 位数字', () => {
        expect(isValidPin('123456')).toBe(true)
        expect(isValidPin('000000')).toBe(true)
        expect(isValidPin('12345')).toBe(false)
        expect(isValidPin('1234567')).toBe(false)
        expect(isValidPin('12a456')).toBe(false)
        expect(isValidPin(123456)).toBe(false)
        expect(isValidPin(null)).toBe(false)
    })
})

describe('PIN 哈希与校验', () => {
    it('同 PIN 两次哈希因随机盐不同而不同，且都能通过校验', () => {
        const first = hashPin('123456')
        const second = hashPin('123456')
        expect(first).not.toBe(second)
        expect(verifyPin('123456', first)).toBe(true)
        expect(verifyPin('123456', second)).toBe(true)
    })

    it('错误 PIN 与畸形哈希串被拒绝', () => {
        const stored = hashPin('123456')
        expect(verifyPin('654321', stored)).toBe(false)
        expect(verifyPin('123456', 'not-a-hash')).toBe(false)
        expect(verifyPin('123456', 'abc:def')).toBe(false)
        expect(verifyPin('12345', stored)).toBe(false)
    })
})
