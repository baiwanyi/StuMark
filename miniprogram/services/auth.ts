/**
 * 登录服务：封装家长 bootstrap 与孩子 PIN 登录，把后端签发的令牌与身份写入会话 store。
 * 复用约定：统一经 services/api 的 callApi 调用，均免鉴权且不从本地读取令牌；
 * 角色与孩子标识类型来自同步生成的 shared/types。
 * 关键约束：隐私版本随请求显式传入，PIN 明文只在登录请求中出现、不持久化；
 * 登录成功后才写会话，失败保持原会话不变。
 */
import { callApi } from './api'
import { type FamilyRole } from '../shared/types/permissions'
import { getChildHint, hasBootstrapped, markBootstrapped, markChildLogin, setSession } from '../store/session'

/** 隐私政策版本：与服务端同意留痕口径一致 */
export const PRIVACY_VERSION = 'v1'

/** bootstrap 接口返回数据 */
interface BootstrapResult {
    readonly accessToken: string
    readonly familyId: number
    readonly memberId: number
    readonly role: FamilyRole
    readonly childIds: readonly number[]
}

/** 四份协议同意标志：首次注册必填，重签由后端解析分支不校验 */
export interface ConsentFlags {
    readonly privacyPolicy: boolean
    readonly childrenRules: boolean
    readonly creditTerms: boolean
    readonly membershipAgreement: boolean
}

/** 重签时的占位同意：后端解析分支忽略 */
const REPLAY_CONSENTS: ConsentFlags = {
    privacyPolicy: false,
    childrenRules: false,
    creditTerms: false,
    membershipAgreement: false,
}

/** 登录入参 */
export interface BootstrapInput {
    readonly nickname: string
    readonly avatarUrl?: string
    readonly consents?: ConsentFlags
}

/**
 * 引导登录：首次进入注册家庭，再次进入由云上下文 OPENID 幂等重签。
 * 令牌与身份只在成功后写入内存会话，冷启动需重新调用本方法恢复。
 */
export async function bootstrap(input: BootstrapInput): Promise<BootstrapResult> {
    const consents = input.consents ?? REPLAY_CONSENTS
    const result = await callApi<BootstrapResult>('family', 'bootstrap', {
        nickname: input.nickname,
        avatarUrl: input.avatarUrl ?? '',
        privacyVersion: PRIVACY_VERSION,
        consents: {
            privacyPolicy: consents.privacyPolicy,
            childrenRules: consents.childrenRules,
            creditTerms: consents.creditTerms,
            membershipAgreement: consents.membershipAgreement,
        },
    })
    setSession({
        accessToken: result.accessToken,
        userId: String(result.memberId),
        familyId: String(result.familyId),
        role: result.role,
        currentChildId: result.childIds.length === 1 ? String(result.childIds[0]) : null,
        actAsTicket: null,
    })
    markBootstrapped()
    return result
}

/** 孩子 PIN 登录入参 */
export interface PinLoginInput {
    readonly familyCode: string
    readonly childProfileId: number
    readonly pin: string
}

/** 孩子 PIN 登录结果 */
export interface PinLoginResult {
    readonly accessToken: string
    readonly familyId: number
    readonly memberId: number
    readonly role: 'child'
    readonly childProfileId: number
}

/** 孩子端登录：PIN 明文仅用于本次请求，成功后写会话并记录非敏感孩子标记 */
export async function loginByPin(input: PinLoginInput): Promise<PinLoginResult> {
    const result = await callApi<PinLoginResult>('auth', 'login-by-pin', {
        familyCode: input.familyCode,
        childProfileId: input.childProfileId,
        pin: input.pin,
    })
    setSession({
        accessToken: result.accessToken,
        userId: String(result.memberId),
        familyId: String(result.familyId),
        role: 'child',
        currentChildId: String(result.childProfileId),
        actAsTicket: null,
    })
    markChildLogin({
        familyId: String(result.familyId),
        memberId: String(result.memberId),
        childProfileId: String(result.childProfileId),
    })
    return result
}

/** 冷启动静默恢复：家长有引导标记时重签令牌；孩子因 PIN 不持久化，需重新登录。
 * @returns 是否成功恢复会话；失败返回 false，由调用方决定跳转家长或孩子登录页。
 */
export async function restoreSession(): Promise<boolean> {
    if (getChildHint() !== null) return false
    if (!hasBootstrapped()) return false
    try {
        await bootstrap({ nickname: '' })
        return true
    } catch {
        return false
    }
}
