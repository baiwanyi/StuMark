/**
 * 小程序入口：初始化云开发环境并挂载会话恢复Promise，供页面等待登录态就绪。
 * 复用约定：环境 ID 来自 utils/config，静默恢复经 services/auth；页面经 waitForBootstrapped 等待后判断跳转。
 * 关键约束：只在此处调用 wx.cloud.init；恢复只读本地引导标记、不注册新用户；业务页面统一经 services 调用云函数。
 */
import { restoreSession } from './services/auth'
import { CLOUD_ENV_ID } from './utils/config'

/** 会话恢复 Promise：onLaunch 赋值，页面按需等待 */
let bootstrapped: Promise<boolean> = Promise.resolve(false)

/** 等待会话恢复完成：页面在 onLoad 调用以判断是否需要引导登录 */
export function waitForBootstrapped(): Promise<boolean> {
    return bootstrapped
}

App({
    onLaunch(): void {
        wx.cloud.init({ env: CLOUD_ENV_ID, traceUser: true })
        bootstrapped = restoreSession()
    },
})
