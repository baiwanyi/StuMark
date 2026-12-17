/**
 * 小程序入口：初始化云开发环境并注册应用级配置。
 * 复用约定：环境 ID 与云函数名集中来自 utils/config；会话状态通过 store/session 读写。
 * 关键约束：只在此处调用 wx.cloud.init；业务页面统一经 services/api 调用云函数，禁止页面直接调用。
 */
import { CLOUD_ENV_ID } from './utils/config'

App({
    onLaunch(): void {
        wx.cloud.init({ env: CLOUD_ENV_ID, traceUser: true })
    },
})
