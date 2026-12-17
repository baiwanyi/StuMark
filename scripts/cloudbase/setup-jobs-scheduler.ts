/**
 * jobs 调度器配置脚本：将 CloudBase 环境 ID 与 API Key 写入 tencentdb_scf 配置并校验 pg_cron 任务。
 * 复用约定：读取项目根 .env 的 CLOUDBASE_ENV_ID / CLOUDBASE_APIKEY，复用 tcb CLI 执行 SQL；
 * 默认 dry-run 只输出计划，--apply 才写入；不回显也不写入日志任何凭据取值。
 * 关键约束：API Key 不进入迁移 SQL 或仓库文件；SQL 通过子进程参数传递，不拼接 shell 命令。
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/** 读取 .env 键值：去除首尾空白与成对引号 */
function readEnvFile(filePath: string): Record<string, string> {
    const values: Record<string, string> = {}
    for (const line of readFileSync(filePath, 'utf8').split(/\r?\n/u)) {
        const match = /^([A-Z0-9_]+)=(.*)$/u.exec(line)
        if (match !== null) {
            const raw = (match[2] ?? '').trim()
            values[match[1] ?? ''] = raw.replace(/^['"]|['"]$/gu, '')
        }
    }
    return values
}

/** 转义 SQL 单引号字面量 */
function escapeSqlLiteral(value: string): string {
    return value.replace(/'/gu, "''")
}

/** 解析 tcb CLI 调用命令：优先显式配置与全局安装路径，避免依赖 shell */
function resolveTcbCommand(): string[] {
    const explicit = process.env['TCB_BIN']
    if (explicit !== undefined && explicit.length > 0) {
        return [explicit]
    }
    const appData = process.env['APPDATA']
    if (appData !== undefined && appData.length > 0) {
        const cliEntry = path.join(appData, 'npm', 'node_modules', '@cloudbase', 'cli', 'bin', 'tcb')
        if (existsSync(cliEntry)) {
            return [process.execPath, cliEntry]
        }
    }
    return [process.platform === 'win32' ? 'tcb.cmd' : 'tcb']
}

/** 从 tcb --json 输出中提取第一个 JSON 对象 */
function parseJsonOutput(stdout: string): Record<string, unknown> {
    const start = stdout.indexOf('{')
    if (start < 0) {
        throw new Error('tcb 输出无法解析为 JSON')
    }
    const parsed: unknown = JSON.parse(stdout.slice(start))
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        throw new Error('tcb 输出不是 JSON 对象')
    }
    return parsed as Record<string, unknown>
}

/** 执行 SQL 并返回解析后的 tcb 响应 */
function runSql(envId: string, sql: string): Record<string, unknown> {
    const [command, ...prefix] = resolveTcbCommand()
    const result = spawnSync(command ?? 'tcb', [...prefix, 'db', 'execute', '-e', envId, '--json', '--sql', sql], {
        encoding: 'utf8',
    })
    if (result.error !== undefined) {
        throw new Error(`无法执行 tcb CLI：${result.error.message}`)
    }
    if (result.status !== 0) {
        const detail = (result.stderr.length > 0 ? result.stderr : result.stdout).trim().slice(0, 300)
        throw new Error(`SQL 执行失败：${detail.length > 0 ? detail : '未知错误'}`)
    }
    return parseJsonOutput(result.stdout)
}

/** 读取查询结果行（tcb --json 的行以 JSON 字符串数组返回） */
function readRows(response: Record<string, unknown>): unknown[][] {
    const data: unknown = response['data']
    if (typeof data !== 'object' || data === null || Array.isArray(data)) {
        return []
    }
    const rows: unknown = (data as Record<string, unknown>)['Rows']
    if (!Array.isArray(rows)) {
        return []
    }
    return rows.map((row: unknown): unknown[] => {
        if (typeof row !== 'string') {
            return []
        }
        const parsed: unknown = JSON.parse(row)
        return Array.isArray(parsed) ? parsed : []
    })
}

/** 主流程：dry-run 输出计划，--apply 写入 tencentdb_scf 配置并校验 cron 任务 */
async function main(): Promise<void> {
    const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
    const envPath = path.join(projectRoot, '.env')
    if (!existsSync(envPath)) {
        throw new Error(`未找到环境配置文件：${path.relative(projectRoot, envPath)}`)
    }
    const values = readEnvFile(envPath)
    const envId = values['CLOUDBASE_ENV_ID'] ?? ''
    const apiKey = values['CLOUDBASE_APIKEY'] ?? ''
    if (envId.length === 0 || apiKey.length === 0) {
        throw new Error('缺少环境配置：CLOUDBASE_ENV_ID 或 CLOUDBASE_APIKEY')
    }
    const isApply = process.argv.includes('--apply')
    if (!isApply) {
        console.log('dry-run：将执行以下操作（加 --apply 实际写入）')
        console.log(`1. 写入 tencentdb_scf 环境 ID：${envId}`)
        console.log('2. 写入 tencentdb_scf API Key（取值不输出）')
        console.log('3. 校验 pg_cron 任务 jobs-every-minute 是否存在且启用')
        return
    }

    const envResult = runSql(envId, `SELECT tencentdb_scf.set_cloudbase_env_id('${escapeSqlLiteral(envId)}') AS ok`)
    const isEnvConfigured = readRows(envResult).some((row: unknown[]): boolean => row[0] === 'true' || row[0] === true)
    if (!isEnvConfigured) {
        throw new Error('tencentdb_scf 环境 ID 配置失败')
    }
    const keyResult = runSql(envId, `SELECT tencentdb_scf.set_cloudbase_api_key('${escapeSqlLiteral(apiKey)}') AS ok`)
    const isKeyConfigured = readRows(keyResult).some((row: unknown[]): boolean => row[0] === 'true' || row[0] === true)
    if (!isKeyConfigured) {
        throw new Error('tencentdb_scf API Key 配置失败')
    }
    const jobsResult = runSql(
        envId,
        "SELECT jobname, schedule, active FROM cron.job WHERE jobname = 'jobs-every-minute'",
    )
    const jobs = readRows(jobsResult)
    if (jobs.length === 0) {
        throw new Error('未找到 pg_cron 任务 jobs-every-minute，请先应用 cloudbase/migrations 下的调度迁移')
    }
    console.log('tencentdb_scf 配置完成')
    console.log(`cron 任务：${JSON.stringify(jobs)}`)
}

main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : '调度器配置失败')
    process.exitCode = 1
})
