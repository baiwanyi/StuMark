/**
 * jobs 数据库端口惰性封装：进程内共享 CloudBaseApp 与 PostgREST RPC 客户端。
 * 复用约定：复用 cloudbaseone/sdk 的 CloudBaseApp 与 cloudbaseone/sdk/pg 的 createCloudBasePgRestRpc；
 * 配置来自 lib/config，业务任务只经本模块的参数化 RPC 访问数据；AI 经 app.raw 官方实例注入。
 * 关键约束：惰性初始化且幂等；不在此拼接 SQL、不暴露连接或凭据；纯规则模块不顶层导入本文件。
 */
import { getJobsConfig } from './config'
import type { CloudBaseApp } from 'cloudbaseone/sdk'
import type { PgRestRpcClient } from 'cloudbaseone/sdk/pg'

/** 进程内共享端口 */
interface JobPorts {
    readonly app: CloudBaseApp
    readonly rpc: PgRestRpcClient
}

let cachedPorts: JobPorts | null = null

/** 获取进程内共享端口：首次调用时按配置初始化 SDK */
async function getPorts(): Promise<JobPorts> {
    if (cachedPorts === null) {
        const sdk = await import('cloudbaseone/sdk')
        const pg = await import('cloudbaseone/sdk/pg')
        const config = getJobsConfig()
        const app = sdk.CloudBaseApp.getInstance({ env: config.envId, region: config.region, accessKey: config.apiKey })
        cachedPorts = { app, rpc: pg.createCloudBasePgRestRpc(app) }
    }
    return cachedPorts
}

/** 获取底层 CloudBaseApp：AI 等官方能力经 app.raw 访问 */
export async function getApp(): Promise<CloudBaseApp> {
    return (await getPorts()).app
}

/** 获取进程内共享的 RPC 客户端 */
export async function getRpcClient(): Promise<PgRestRpcClient> {
    return (await getPorts()).rpc
}

/** 调用 RPC 并读取 jsonb 对象；错误或非对象响应抛 Error（由调度器归一为失败摘要） */
export async function callRpcObject(
    functionName: string,
    params: Record<string, unknown>,
): Promise<Record<string, unknown>> {
    const client = await getRpcClient()
    const response = await client.rpc(functionName, params)
    if (response.error !== null && response.error !== undefined) {
        throw new Error('数据库调用失败')
    }
    const data = response.data
    if (typeof data !== 'object' || data === null || Array.isArray(data)) {
        throw new Error('数据库响应异常')
    }
    return data as Record<string, unknown>
}
