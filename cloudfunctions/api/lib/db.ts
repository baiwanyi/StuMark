/**
 * api 数据库客户端初始化薄封装：惰性创建 CloudBaseApp 单例与 PostgREST KV/RPC 端口。
 * 复用约定：复用 cloudbaseone/sdk 的 CloudBaseApp 与 cloudbaseone/sdk/pg 的 PostgREST 适配器，
 * 云函数内无 PG TCP 直连，统一走 app.rdb()；业务 SQL 以参数化 RPC 表达，不在此拼接。
 * 关键约束：配置只从 lib/config 读取；进程内单例避免重复初始化；KV 的 namespace 按用途隔离；
 * 不在此写业务查询，也不把连接或凭据暴露给上层。
 */
import { CloudBaseApp } from 'cloudbaseone/sdk'
import {
    createCloudBasePgRestKvStore,
    createCloudBasePgRestRpc,
    type PgKvStore,
    type PgRestRpcClient,
} from 'cloudbaseone/sdk/pg'
import { getApiConfig } from './config'

/** 惰性持有的数据库端口集合 */
interface DbPorts {
    readonly app: CloudBaseApp
    readonly kv: PgKvStore
    readonly rpc: PgRestRpcClient
}

let cachedPorts: DbPorts | null = null

/** 获取进程内共享的数据库端口：首次调用时按配置初始化 */
export function getDbPorts(): DbPorts {
    if (cachedPorts === null) {
        const config = getApiConfig()
        const app = CloudBaseApp.getInstance({ env: config.envId, region: config.region, accessKey: config.apiKey })
        cachedPorts = {
            app,
            kv: createCloudBasePgRestKvStore(app),
            rpc: createCloudBasePgRestRpc(app),
        }
    }
    return cachedPorts
}

/** 获取 KV 存储端口（幂等/配额/熔断/锁等状态） */
export function getKvStore(): PgKvStore {
    return getDbPorts().kv
}

/** 获取 RPC 端口（业务参数化读写） */
export function getRpcClient(): PgRestRpcClient {
    return getDbPorts().rpc
}

/** 取底层 CloudBaseApp：AI 等官方能力经 app.raw 访问 */
export function getApp(): CloudBaseApp {
    return getDbPorts().app
}
