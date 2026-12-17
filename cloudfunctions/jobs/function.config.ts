/**
 * jobs 云函数部署配置：唯一定时任务函数，CBF 后端不支持定时触发器，
 * 由 CloudBase PostgreSQL 的 pg_cron 经 tencentdb_scf 定时调用 /v1/functions/jobs。
 * 复用约定：defineFunctionConfig 提供配置校验与类型收窄，构建脚本据此生成 cloudbaserc。
 * 关键约束：name 必须与目录名一致；不要声明 timer 触发器（CBF 后端部署会在触发器同步阶段失败）；
 * envKeys 显式声明实际读取的变量：CLOUDBASE_ENV_ID 为 lib/config 必填项，必须在构建期注入产物；
 * 不需要其他变量时保留空的可选列表。
 */
import { defineFunctionConfig } from 'cloudbaseone/config'

export default defineFunctionConfig({
    name: 'jobs',
    timeout: 120,
    memorySize: 1024,
    runtime: 'Nodejs24.11',
    triggers: [{ type: 'event' }],
    envKeys: ['CLOUDBASE_ENV_ID', 'CLOUDBASE_REGION', 'CLOUDBASE_APIKEY'],
    optionalEnvKeys: ['JOBS_BATCH_SIZE'],
    sync: 'optional',
})
