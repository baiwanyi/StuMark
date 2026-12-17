/**
 * 框架 Web 函数构建适配：构建期生成的 server 入口按固定相对路径引用本文件，这里仅转发框架实现。
 * 复用约定：构建器生成 `import { startHttpServer } from '../../packages/runtime/src/middleware/http/server'`。
 * 关键约束：路径与导出名必须与框架构建器一致；框架升级后需复核，不在此增加业务代码。
 */
export { startHttpServer } from '../../../../../node_modules/cloudbaseone/packages/runtime/src/middleware/http/server'
