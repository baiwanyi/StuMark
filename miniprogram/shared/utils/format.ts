/**
 * 跨端格式化与校验工具：基础类型校验与展示脱敏，供双端统一输入校验口径。
 * 复用约定：纯函数、无副作用；仅处理基础类型形状判断与展示脱敏，不承担业务规则。
 * 关键约束：输入校验只做形状判断，服务端仍须进行业务边界校验。
 */

/** 判断是否非空字符串（去除首尾空白后非空） */
export function isNonEmptyString(value: unknown): value is string {
    return typeof value === 'string' && value.trim().length > 0
}

/** 判断是否正整数（安全整数且大于 0） */
export function isPositiveInteger(value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

/** 昵称/姓名脱敏：仅保留首字符，其余以 * 替代 */
export function maskName(name: string): string {
    const chars = Array.from(name)
    if (chars.length <= 1) {
        return '*'
    }
    return `${chars[0] ?? ''}${'*'.repeat(chars.length - 1)}`
}
