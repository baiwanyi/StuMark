/**
 * api 云函数部署配置：唯一业务 HTTP 出口，统一前缀 /api。
 * 复用约定：defineFunctionConfig 提供配置校验与类型收窄，构建脚本据此生成 cloudbaserc 与 Web 入口。
 * 关键约束：name 必须与目录名一致；envKeys 显式声明运行期必填变量（CLOUDBASE_ENV_ID、JWT_SECRET），
 * 构建期注入产物 banner 缺键即失败；微信凭据与 TTL 由后续阶段使用，声明在 optionalEnvKeys；
 * 不得声明未使用的键。
 */
import { defineFunctionConfig } from 'cloudbaseone/config'

export default defineFunctionConfig({
    name: 'api',
    timeout: 120,
    memorySize: 1024,
    runtime: 'Nodejs24.11',
    triggers: [{ type: 'http', path: '/api' }],
    envKeys: ['CLOUDBASE_ENV_ID', 'CLOUDBASE_REGION', 'CLOUDBASE_APIKEY', 'JWT_SECRET'],
    optionalEnvKeys: ['WX_APPID', 'WX_APPSECRET', 'JWT_TTL_SECONDS', 'WX_PAY_OFFER_ID', 'WX_PAY_SIGN_KEY', 'WX_PAY_APPID'],
    sync: 'optional',
})
