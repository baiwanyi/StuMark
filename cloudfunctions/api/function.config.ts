/**
 * api 云函数部署配置：唯一业务 HTTP 出口，统一前缀 /api。
 * 复用约定：defineFunctionConfig 提供配置校验与类型收窄，构建脚本据此生成 cloudbaserc 与 Web 入口。
 * 关键约束：name 必须与目录名一致；envKeys 显式声明实际读取的变量（不需要时写空数组）；
 * 业务密钥域在 S1 按实际读取追加，不得声明未使用的键。
 */
import { defineFunctionConfig } from 'cloudbaseone/config'

export default defineFunctionConfig({
    name: 'api',
    timeout: 120,
    memorySize: 1024,
    runtime: 'Nodejs24.11',
    triggers: [{ type: 'http', path: '/api' }],
    envKeys: [],
    sync: 'optional',
})
