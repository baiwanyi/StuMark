/**
 * api 云函数唯一环境变量收口：集中读取、类型归一与必填校验，入口与业务代码不得直接读 process.env。
 * 复用约定：仅使用 Node 内置 process.env，不引入配置库；返回只读快照，避免运行期被改写。
 * 关键约束：环境 ID 与 JWT 签发密钥缺失时 fail-fast；微信接口凭据由后续内容安全/订阅消息阶段使用，
 * 当前无消费方，缺失给空串不阻断启动；其余非必填项给出确定默认值；
 * 密钥不写日志、不进响应；新增键必须同步 function.config.ts 的 envKeys 声明。
 */

/** api 运行配置：均为构建期/启动期确定的只读值 */
export interface ApiConfig {
    /** CloudBase 环境 ID */
    readonly envId: string
    /** CloudBase 地域：SDK 网关请求头 X-TCB-Region 的来源 */
    readonly region: string
    /** 服务端 API Key：云函数内初始化 SDK 访问 PG 的凭据 */
    readonly apiKey: string
    /** JWT 签发密钥 */
    readonly jwtSecret: string
    /** 微信 AppId，读取上下文身份时校验来源 */
    readonly wxAppId: string
    /** 内容安全与订阅消息接口凭据 */
    readonly wxSecret: string
    /** JWT 有效期（秒） */
    readonly jwtTtlSeconds: number
    /** 微信虚拟支付商品主体标识 */
    readonly wxPayOfferId: string
    /** 微信虚拟支付回调验签密钥（AppKey） */
    readonly wxPayAppKey: string
    /** 微信虚拟支付签约 AppId */
    readonly wxPayAppId: string
}

/** 读取非空环境变量：缺失或空白返回 null */
function readEnv(name: string): string | null {
    const value = process.env[name]
    return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null
}

/** 读取正整数环境变量：非法时回退到默认值 */
function readPositiveInt(name: string, fallback: number): number {
    const raw = readEnv(name)
    if (raw === null) return fallback
    const parsed = Number(raw)
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback
}

/** 读取必填环境变量：缺失时抛出可定位的错误 */
function requireEnv(name: string): string {
    const value = readEnv(name)
    if (value === null) {
        throw new Error(`api 缺少必填环境变量：${name}`)
    }
    return value
}

/** 读取并校验运行配置；模块级缓存保证进程内只解析一次 */
let cachedConfig: ApiConfig | null = null

/** 获取 api 运行配置：首次调用时读取环境变量并校验 */
export function getApiConfig(): ApiConfig {
    if (cachedConfig === null) {
        cachedConfig = {
            envId: requireEnv('CLOUDBASE_ENV_ID'),
            region: requireEnv('CLOUDBASE_REGION'),
            apiKey: requireEnv('CLOUDBASE_APIKEY'),
            jwtSecret: requireEnv('JWT_SECRET'),
            wxAppId: readEnv('WX_APPID') ?? '',
            wxSecret: readEnv('WX_APPSECRET') ?? '',
            jwtTtlSeconds: readPositiveInt('JWT_TTL_SECONDS', 1800),
            wxPayOfferId: readEnv('WX_PAY_OFFER_ID') ?? '',
            wxPayAppKey: readEnv('WX_PAY_SIGN_KEY') ?? '',
            wxPayAppId: readEnv('WX_PAY_APPID') ?? '',
        }
    }
    return cachedConfig
}
