# 学迹 小程序（miniprogram）

微信原生 TypeScript 小程序，UI 按需使用 `tdesign-miniprogram`；主包包含引导、首页、作业、积分、我的与自定义 tabBar，分包包含 `pkg-admin`（家长中心）与 `pkg-share`（分享卡）。

## 首次运行

1. 安装依赖：在仓库根执行 `pnpm install`。
2. 用微信开发者工具打开 `miniprogram/` 目录，填入自己的小程序 AppID（或先使用体验 AppID 预览）。
3. 在开发者工具中执行「工具 → 构建 npm」，生成 `miniprogram_npm`（已在 `.gitignore` 忽略）；主包仅按需引入 `button` / `cell` / `input`。
4. 确认 `utils/config.ts` 中的 `CLOUD_ENV_ID` 与云开发环境一致；`app.ts` 在 `onLaunch` 中调用 `wx.cloud.init`。
5. 部署后端 `api` 云函数（见仓库根 `README`/`cloudfunctions/`）后，页面通过 `services/api.ts` 调用，页面禁止直接调用 `wx.cloud.callFunction` 或 `wx.request`。

## 目录

| 路径 | 说明 |
| --- | --- |
| `app.ts` / `app.json` / `app.wxss` | 应用入口、页面与分包注册、全局样式 |
| `pages/` | 主包页面：onboarding、child-login、home、task/list、task/edit、task/detail、points、mine |
| `packages/pkg-admin/` | 家长中心分包：children、bind-child、rules、membership、orders、credits、ai-usage、audit、privacy、help、agreement |
| `packages/pkg-share/` | 分享卡独立分包：share/card |
| `packages/pkg-stumark/` | 学习中心分包：lesson/list、lesson/detail、preview、note、quiz、weekly/list、weekly/edit |
| `packages/pkg-tools/` | 题库分包：library/list、library/detail |
| `components/` | 业务组件：积分环、点数余额条、作业卡、积分项、倒计时、空态、分享卡容器、孩子切换器 |
| `behaviors/` | 分页、表单校验、请求态、权限可见性 4 个行为 |
| `services/api.ts` | 唯一云函数调用出口：requestId、超时、包络解析与错误码映射 |
| `store/session.ts` | 轻量会话 store（userId / role / familyId / currentChildId）与权限判断 `can` |
| `utils/` | 环境配置、UUID requestId、用户前缀本地存储、自定义 tabBar 同步 |
| `styles/` | design-tokens 与基础样式 |

## 约定

- 共享类型与纯函数在 `miniprogram/shared/` 中以相对路径引用，目录由 `pnpm run miniprogram:sync` 从仓库根 `packages/shared-types`、`packages/shared-utils` 自动生成（不要手工修改）；修改共享源码后重新运行同步，或执行 `pnpm run miniprogram:sync:check` 检查漂移。微信开发者工具与 IDE H5 预览不会解析 tsconfig paths 别名，因此小程序内不使用 `@shared-types/*`、`@shared-utils/*` 别名。
- 类型检查：`pnpm run typecheck:miniprogram`（根 `pnpm run typecheck` 不包含小程序）。
- 视觉变量统一在 `styles/design-tokens.wxss` 定义，不在页面硬编码色值。
- 主包与分包页面均已接入 `services/*` 的真实云函数接口，含事件处理、加载态与错误态；少数能力（规则编辑写入、支付下单、扫码绑定）按规划受外部条件限制，页面已明确标注只读或不可用。
