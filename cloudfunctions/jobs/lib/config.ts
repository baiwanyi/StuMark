/**
 * jobs 云函数唯一环境变量收口：集中读取必填配置与任务参数，其他代码不得直接读 process.env。
 * 复用约定：只用 Node 内置 process.env，返回只读快照；任务参数（窗口时区、批量大小）有确定默认值。
 * 关键约束：环境 ID 缺失时 fail-fast；参数非法回退默认值；凭据不写日志；新增键同步 function.config.ts。
 */
/** jobs 运行配置 */
export interface JobsConfig {
    /** CloudBase 环境 ID */
    readonly envId: string
    /** 单次任务扫描批量上限 */
    readonly batchSize: number
}

/** 读取非空环境变量 */
function readEnv(name: string): string | null {
    const value = process.env[name]
    return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null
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
        const envId = readEnv('CLOUDBASE_ENV_ID')
        if (envId === null) {
            throw new Error('jobs 缺少必填环境变量：CLOUDBASE_ENV_ID')
        }
        cachedConfig = {
            envId,
            batchSize: readPositiveInt('JOBS_BATCH_SIZE', 200),
        }
    }
    return cachedConfig
}
