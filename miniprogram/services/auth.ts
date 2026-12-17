/**
 * 登录服务：封装 family.bootstrap 引导接口，把后端签发的令牌与身份写入会话 store。
 * 复用约定：统一经 services/api 的 callApi 调用，bootstrap 免鉴权且不从本地读取令牌；
 * 角色与孩子标识类型来自同步生成的 shared/types。
 * 关键约束：隐私版本随请求显式传入且不拼接本地敏感信息；登录成功后才写会话，失败保持原会话不变。
 */
import { callApi } from './api'
import { type FamilyRole } from '../shared/types/permissions'
import { hasBootstrapped, markBootstrapped, setSession } from '../store/session'

/** 隐私政策版本：与服务端同意留痕口径一致 */
const PRIVACY_VERSION = 'v1'

/** bootstrap 接口返回数据 */
interface BootstrapResult {
    readonly accessToken: string
    readonly familyId: number
    readonly memberId: number
    readonly role: FamilyRole
    readonly childIds: readonly number[]
}

/** 登录入参 */
export interface BootstrapInput {
    readonly nickname: string
    readonly avatarUrl?: string
}

/**
 * 引导登录：首次进入注册家庭，再次进入由云上下文 OPENID 幂等重签。
 * 令牌与身份只在成功后写入内存会话，冷启动需重新调用本方法恢复。
 */
export async function bootstrap(input: BootstrapInput): Promise<BootstrapResult> {
    const result = await callApi<BootstrapResult>('family', 'bootstrap', {
        nickname: input.nickname,
        avatarUrl: input.avatarUrl ?? '',
        privacyVersion: PRIVACY_VERSION,
    })
    setSession({
        accessToken: result.accessToken,
        userId: String(result.memberId),
        familyId: String(result.familyId),
        role: result.role,
        currentChildId: result.childIds.length === 1 ? String(result.childIds[0]) : null,
    })
    markBootstrapped()
    return result
}

/**
 * 冷启动静默恢复：仅当本地已有引导标记时重签令牌，新用户不做任何注册。
 * @returns 是否成功恢复会话；失败返回 false，由调用方决定是否跳转 onboarding。
 */
export async function restoreSession(): Promise<boolean> {
    if (!hasBootstrapped()) return false
    try {
        await bootstrap({ nickname: '' })
        return true
    } catch {
        return false
    }
}
