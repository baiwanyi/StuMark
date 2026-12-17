/**
 * 轻量会话 store：维护 userId、角色、家庭与当前孩子，并提供订阅与权限判断。
 * 复用约定：角色权限矩阵来自同步生成的 shared/types/permissions；页面通过 subscribeSession 订阅变更后 setData。
 * 关键约束：不持久化敏感信息到本地；登录态由云函数身份决定，前端 session 只作展示与权限显隐。
 */
import { ROLE_PERMISSIONS, type FamilyRole, type PermissionKey } from '../shared/types/permissions'

/** 会话快照 */
export interface SessionState {
    readonly userId: string | null
    readonly role: FamilyRole | null
    readonly familyId: string | null
    readonly currentChildId: string | null
}

/** 会话变更监听器 */
export type SessionListener = (state: SessionState) => void

const INITIAL_STATE: SessionState = { userId: null, role: null, familyId: null, currentChildId: null }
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

/** 判断当前角色是否拥有指定权限（前端仅用于显隐，服务端仍需二次校验） */
export function can(permission: PermissionKey): boolean {
    if (state.role === null) {
        return false
    }
    return ROLE_PERMISSIONS[state.role].includes(permission)
}
