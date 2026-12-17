/**
 * api RPC 数据访问薄封装：把 PostgREST rpc 调用收口为「读 jsonb 数据对象」与「只调用」两类方法。
 * 复用约定：RPC 端口来自 lib/db 的惰性单例；错误统一抛 ApiError(INTERNAL_ERROR)，不回显数据库细节。
 * 关键约束：业务只传参数化 params，不拼接 SQL；返回对象字段读取后由各 service 做形状收窄；
 * rpc 的 falsy 标量归一问题由数据库端 jsonb 包装规避，本模块只接受对象形态 data。
 */
import { ApiError } from './errors'

/** 读取 RPC 返回的 jsonb 对象；非对象或无错误响应抛 INTERNAL_ERROR */
export async function callRpcObject(
    functionName: string,
    params: Record<string, unknown>,
): Promise<Record<string, unknown>> {
    const { getRpcClient } = await import('./db')
    const response = await getRpcClient().rpc(functionName, params)
    if (response.error !== null && response.error !== undefined) {
        throw new ApiError('INTERNAL_ERROR', '数据处理失败')
    }
    const data = response.data
    if (typeof data !== 'object' || data === null || Array.isArray(data)) {
        throw new ApiError('INTERNAL_ERROR', '数据处理失败')
    }
    return data as Record<string, unknown>
}

/** 从 RPC 结果读取非负整数：缺失或非法返回 null */
export function readInt(value: unknown): number | null {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null
}

/** 从 RPC 结果读取布尔值：严格等于 expected 才返回 true */
export function readBool(value: unknown, expected = true): boolean {
    return value === expected
}

/** 从 RPC 结果读取对象数组，非数组返回空数组 */
export function readObjectArray(value: unknown): Record<string, unknown>[] {
    if (!Array.isArray(value)) return []
    return value.filter((item): item is Record<string, unknown> =>
        typeof item === 'object' && item !== null && !Array.isArray(item),
    )
}
