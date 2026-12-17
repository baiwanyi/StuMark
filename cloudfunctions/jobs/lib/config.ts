/**
 * jobs 云函数唯一环境变量收口：集中读取必填配置与任务参数，其他代码不得直接读 process.env。
 * 复用约定：只用 Node 内置 process.env，返回只读快照；任务参数（窗口时区、批量大小）有确定默认值。
 * 关键约束：环境 ID 缺失时 fail-fast；参数非法回退默认值；凭据不写日志；新增键同步 function.config.ts。
 */
/** jobs 运行配置 */
export interface JobsConfig {
    /** CloudBase 环境 ID */
    readonly envId: string
    /** CloudBase 地域：SDK 网关请求头 X-TCB-Region 的来源 */
    readonly region: string
    /** 服务端 API Key：云函数内初始化 SDK 访问 PG 的凭据 */
    readonly apiKey: string
    /** 单次任务扫描批量上限 */
    readonly batchSize: number
}

/** 读取非空环境变量 */
function readEnv(name: string): string | null {
    const value = process.env[name]
    return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null
}

/** 读取必填环境变量：缺失时抛出可定位的错误 */
function requireEnv(name: string): string {
    const value = readEnv(name)
    if (value === null) {
        throw new Error(`jobs 缺少必填环境变量：${name}`)
    }
    return value
}

/** 读取正整数环境变量，非法回退默认值 */
function readPositiveInt(name: string, fallback: number): number {
    const raw = readEnv(name)
    if (raw === null) return fallback
    const parsed = Number(raw)
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback
}

let cachedConfig: JobsConfig | null = null

/** 获取 jobs 运行配置：首次调用读取环境变量并校验 */
export function getJobsConfig(): JobsConfig {
    if (cachedConfig === null) {
        cachedConfig = {
            envId: requireEnv('CLOUDBASE_ENV_ID'),
            region: requireEnv('CLOUDBASE_REGION'),
            apiKey: requireEnv('CLOUDBASE_APIKEY'),
            batchSize: readPositiveInt('JOBS_BATCH_SIZE', 200),
        }
    }
    return cachedConfig
}
