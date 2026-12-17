/**
 * 本地存储工具：按用户前缀隔离草稿读写与清理，避免多账号/多孩子串数据。
 * 复用约定：所有键统一为 u<userId>:<namespace>:<key>；页面只通过本工具访问 wx 存储。
 * 关键约束：只存储非敏感草稿；读取失败回落默认值，不把异常抛给页面。
 */

/** 存储键前缀：按 userId 隔离 */
function userKeyPrefix(userId: string): string {
    return `u${userId}:`
}

/** 写入草稿 */
export function saveDraft(userId: string, key: string, value: unknown): void {
    try {
        wx.setStorageSync(`${userKeyPrefix(userId)}${key}`, JSON.stringify(value))
    } catch {
        // 存储满或序列化失败时静默忽略，草稿不阻断主流程
    }
}

/** 读取草稿，缺失或解析失败返回默认值 */
export function readDraft<T>(userId: string, key: string, fallback: T): T {
    try {
        const raw: unknown = wx.getStorageSync(`${userKeyPrefix(userId)}${key}`)
        if (typeof raw !== 'string' || raw.length === 0) {
            return fallback
        }
        const parsed: unknown = JSON.parse(raw)
        return parsed as T
    } catch {
        return fallback
    }
}

/** 删除单个草稿 */
export function removeDraft(userId: string, key: string): void {
    try {
        wx.removeStorageSync(`${userKeyPrefix(userId)}${key}`)
    } catch {
        // 删除失败不影响页面
    }
}

/** 清理指定用户的全部本地存储（切换/退出时调用） */
export function clearUserStorage(userId: string): void {
    const prefix = userKeyPrefix(userId)
    try {
        const info = wx.getStorageInfoSync()
        for (const key of info.keys) {
            if (key.startsWith(prefix)) {
                wx.removeStorageSync(key)
            }
        }
    } catch {
        // 读取存储信息失败时跳过清理
    }
}
