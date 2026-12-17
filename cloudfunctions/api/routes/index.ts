/**
 * api 路由汇总：合并各业务域声明，供统一入口一次性注册。
 * 复用约定：各域只导出 RouteDefinition 数组，本文件不承载业务逻辑；新增域只需追加导入与展开。
 * 关键约束：路由路径相对 pathPrefix('/api') 书写；域间不得出现重复路径，重复由框架注册表暴露。
 */
import { type RouteDefinition } from 'cloudbaseone/runtime/core'
import { adminRoutes } from './admin'
import { billingRoutes } from './billing'
import { exchangeRoutes } from './exchange'
import { familyRoutes } from './family'
import { libraryRoutes } from './library'
import { pinAuthRoutes } from './pin-auth'
import { pointRoutes } from './point'
import { privacyRoutes } from './privacy'
import { quotaRoutes } from './quota'
import { stumarkRoutes } from './stumark'
import { taskRoutes } from './task'
import { weeklyRoutes } from './weekly'
import { type ApiPayload, type ApiScope } from '../lib/response'

/** 全部业务路由：MVP 域 + S4 商业化/家长中心/隐私行权 + P1 学习中心/周报/题库 */
export const apiRoutes: readonly RouteDefinition<ApiScope, ApiPayload>[] = [
    ...familyRoutes,
    ...pinAuthRoutes,
    ...pointRoutes,
    ...exchangeRoutes,
    ...quotaRoutes,
    ...taskRoutes,
    ...billingRoutes,
    ...adminRoutes,
    ...privacyRoutes,
    ...stumarkRoutes,
    ...weeklyRoutes,
    ...libraryRoutes,
]
