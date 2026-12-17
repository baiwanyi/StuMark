/**
 * 小程序运行配置：集中维护 CloudBase 环境、云函数名与请求超时。
 * 复用约定：app.ts 与 services/api 共用本文件，不在页面中重复声明常量。
 * 关键约束：只放可公开的配置项；API Key、密钥等敏感凭据禁止进入小程序包。
 */

/** CloudBase 环境 ID（来自项目云开发环境，不是密钥） */
export const CLOUD_ENV_ID = 'baiwanyi-d0g9dlhnedee13a39'

/** 业务唯一云函数名 */
export const API_FUNCTION_NAME = 'api'

/** 云函数调用超时（毫秒） */
export const API_TIMEOUT_MS = 15_000
