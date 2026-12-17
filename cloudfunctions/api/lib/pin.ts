/**
 * 孩子 PIN 哈希与校验：使用 Node 内置 scrypt 加盐派生，存 <saltHex>:<hashHex>，恒定时间比较。
 * 复用约定：随机盐用 Node 内置 randomBytes，比较复用 cloudbaseone/runtime/middleware 的 isEqualDigest；
 * 密钥派生参数与 PIN 格式在本模块收口，供服务端单测与登录服务共用。
 * 关键约束：PIN 仅接受 6 位数字，明文不写库不写日志；哈希串格式固定，非法串一律校验失败；
 * scrypt 为 CPU 密集型，仅在登录/设 PIN 端点调用，不进入高频路径。
 */
import { randomBytes, scryptSync } from 'node:crypto'
import { isEqualDigest } from 'cloudbaseone/runtime/middleware'

/** scrypt 派生密钥长度（字节） */
const KEY_LENGTH = 32
/** 盐长度（字节） */
const SALT_LENGTH = 16

/** 判断是否为合法 6 位数字 PIN */
export function isValidPin(value: unknown): value is string {
    return typeof value === 'string' && /^\d{6}$/.test(value)
}

/** 用给定盐派生 PIN 的十六进制哈希 */
function derive(pin: string, salt: Buffer): string {
    return scryptSync(pin, salt, KEY_LENGTH).toString('hex')
}

/** 生成 PIN 哈希串：<saltHex>:<hashHex>，随机盐由密码学安全源产生 */
export function hashPin(pin: string): string {
    const salt = randomBytes(SALT_LENGTH)
    return `${salt.toString('hex')}:${derive(pin, salt)}`
}

/** 校验 PIN 与哈希串：格式非法或不一致返回 false，比较为恒定时间 */
export function verifyPin(pin: string, stored: string): boolean {
    if (!isValidPin(pin) || typeof stored !== 'string') return false
    const parts = stored.split(':')
    if (parts.length !== 2) return false
    const saltHex = parts[0] ?? ''
    const hashHex = parts[1] ?? ''
    if (!/^[0-9a-f]+$/i.test(saltHex) || !/^[0-9a-f]+$/i.test(hashHex)) return false
    let salt: Buffer
    try {
        salt = Buffer.from(saltHex, 'hex')
    } catch {
        return false
    }
    if (salt.length === 0) return false
    return isEqualDigest(derive(pin, salt), hashHex)
}
