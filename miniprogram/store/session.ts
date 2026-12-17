/**
 * 轻量会话 store：维护 userId、角色、家庭、当前孩子与访问令牌，并提供订阅与权限判断。
 * 复用约定：角色权限矩阵来自同步生成的 shared/types/permissions；页面通过 subscribeSession 订阅变更后 setData。
 * 关键约束：不持久化令牌到本地，冷启动由 bootstrap 幂等重签恢复；登录态由云函数裁决，前端 session 只作展示与权限显隐。
 */
import { ROLE_PERMISSIONS, type FamilyRole, type PermissionKey } from '../shared/types/permissions'

/** 会话快照 */
export interface SessionState {
    readonly userId: string | null
    readonly role: FamilyRole | null
    readonly familyId: string | null
    readonly currentChildId: string | null
    /** 访问令牌：仅内存持有，冷启动经 bootstrap 重新获取 */
    readonly accessToken: string | null
    /** 家长代操作票据：仅内存持有，重新验证 PIN 后刷新 */
    readonly actAsTicket: string | null
    /** 票据过期标记：写操作收到 ACT_AS_REQUIRED 时置位，供页面引导重新验证 */
    readonly actAsExpired: boolean
}

/** 会话变更监听器 */
export type SessionListener = (state: SessionState) => void

const INITIAL_STATE: SessionState = {
    userId: null,
    role: null,
    familyId: null,
    currentChildId: null,
    accessToken: null,
    actAsTicket: null,
    actAsExpired: false,
}
let state: SessionState = INITIAL_STATE
const listeners = new Set<SessionListener>()

/** 读取当前会话快照 */
export function getSession(): SessionState {
    return state
}

/** 合并更新会话并通知订阅者 */
export function setSession(patch: Partial<SessionState>): void {
    state = { ...state, ...patch }
    for (const listener of listeners) {
        listener(state)
    }
}

/** 订阅会话变化，返回取消订阅函数 */
export function subscribeSession(listener: SessionListener): () => void {
    listeners.add(listener)
    return (): void => {
        listeners.delete(listener)
    }
}

/** 清空会话（退出/切换账号时调用） */
export function resetSession(): void {
    setSession(INITIAL_STATE)
}

/** 已引导标记键：只记录是否完成过 bootstrap，不含令牌或身份信息 */
const BOOTSTRAPPED_KEY = 'session:bootstrapped'

/** 读取是否已引导：仅用于冷启动是否静默恢复会话 */
export function hasBootstrapped(): boolean {
    try {
        return wx.getStorageSync(BOOTSTRAPPED_KEY) === true
    } catch {
        return false
    }
}

/** 写入已引导标记：在 bootstrap 成功后调用 */
export function markBootstrapped(): void {
    try {
        wx.setStorageSync(BOOTSTRAPPED_KEY, true)
    } catch {
        // 标记写入失败只影响下次冷启动的静默恢复，不影响本次会话
    }
}

/** 孩子登录标记键：只记录孩子身份概要，不含令牌或 PIN */
const CHILD_HINT_KEY = 'session:child-hint'

/** 孩子登录标记：不含令牌与 PIN，冷启动据此判断需重新 PIN 登录 */
export interface ChildLoginHint {
    readonly familyId: string
    readonly memberId: string
    readonly childProfileId: string
}

/** 读取孩子登录标记 */
export function getChildHint(): ChildLoginHint | null {
    try {
        const value = wx.getStorageSync(CHILD_HINT_KEY)
        if (typeof value !== 'object' || value === null) return null
        const row = value as Record<string, unknown>
        if (typeof row['familyId'] !== 'string' || typeof row['memberId'] !== 'string'
            || typeof row['childProfileId'] !== 'string') return null
        return { familyId: row['familyId'], memberId: row['memberId'], childProfileId: row['childProfileId'] }
    } catch {
        return null
    }
}

/** 写入孩子登录标记 */
export function markChildLogin(hint: ChildLoginHint): void {
    try {
        wx.setStorageSync(CHILD_HINT_KEY, hint)
        wx.setStorageSync(BOOTSTRAPPED_KEY, false)
    } catch {
        // 标记写入失败只影响下次冷启动的页面守卫，不影响本次会话
    }
}

/** 清除孩子登录标记：切回家长登录时调用 */
export function clearChildHint(): void {
    try {
        wx.removeStorageSync(CHILD_HINT_KEY)
    } catch {
        // 清理失败不影响会话状态
    }
}

/** 判断当前角色是否拥有指定权限（前端仅用于显隐，服务端仍需二次校验） */
export function can(permission: PermissionKey): boolean {
    if (state.role === null) {
        return false
    }
    return ROLE_PERMISSIONS[state.role].includes(permission)
}
