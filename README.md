# 学迹（StuMark · CloudBase 版）

> 智能学习管理，让成长有迹可循，使每一分都闪闪发光。

通过积分奖惩机制培养孩子的学习习惯和自律性。当前工程为**微信原生小程序 + CloudBase 云函数 + PostgreSQL** 的重构版本，运行在 `cloudbase` 分支；旧版 Express + React 单用户实现已归档只读。

## 当前开发状态

阶段路线见 `docs/小程序开发方案.md`，当前进度：

| 阶段 | 状态 |
|------|------|
| Gate 0 工程骨架与配置冻结 | 已完成 |
| S1 后端地基（身份、租户隔离、账本） | 已完成 |
| S2 小程序骨架（引导、首页、分包、组件） | 已完成 |
| S3 业务闭环（作业→AI 评分→积分→兑换→分享） | 已完成 |
| S4 商业化与家长中心（后端查询、家长页、隐私行权、PIN 代操作） | 代码已完成 |
| S4 后续增强（P1 学习中心/周报/题库、多孩子切换、票据代写、兑换撤销） | 已完成 |
| S5 提审 / S6 上线 | 未开始，依赖真机走查、协议法务定稿与外部审核 |

**明确待开放的能力**（代码内已标注，非缺陷）：

- 支付下单与补单：`pkg-admin/membership` 与 `orders` 只读，需虚拟支付开通与沙箱验证
- 规则编辑写入：`pkg-admin/rules` 只读，待写入端点与审计完善
- 扫码绑定孩子：待平台侧能力开放
- 协议正文：待法务定稿

## 产品功能

- **积分奖惩**：作业评分（A+~E）自动加扣分、考试分数、自定义规则、月度结算；积分兑换（娱乐时间/现金）、预支分期、每月 1 日自动还款
- **作业全链路**：创建/提交作文、思维导图、读书笔记；AI 评分、起名、出题、对话；AI 异步长任务与超时恢复
- **学习中心（P1）**：周报（SMART 目标 + AI 分析与对话）、费曼学习心得（AI 评估 + 10 题测验）、云端题库、字帖语料
- **家庭多用户**：家长—孩子角色、家庭码邀请与轮换、孩子 PIN 登录、家长凭 PIN 换取 30 分钟 actAs 票据代写、多孩子读数据切换
- **合规与隐私**：四份协议分别同意留痕、数据导出/撤回同意/账号注销、AI 生成内容标识
- **分享卡**：Canvas 2D 原生绘制，不含价格与支付引导

## 技术栈

| 类别 | 选型 |
|------|------|
| 后端 | CloudBase 云函数 2 个：`api`（唯一业务 Web 函数）+ `jobs`（唯一定时任务函数），Node.js + TypeScript |
| 数据库 | CloudBase PostgreSQL（`cloudbase/migrations/` 24 个迁移、`seeds/` 5 个种子），全参数化 RPC 访问 |
| 定时调度 | PostgreSQL `pg_cron` + `tencentdb_scf` 每分钟调用 `jobs`，分布式锁认领任务（非云函数 timer 触发器） |
| 认证 | 微信 OPENID + access/refresh token + `token_version`；孩子端家庭码 + PIN；家长代写票据 |
| 前端 | 微信原生 TypeScript 小程序 + TDesign miniprogram（按需引入），自定义 tabBar |
| SDK | `@cloudbase/js-sdk` 3.x |
| 共享代码 | `packages/shared-types`、`packages/shared-utils` 经 `pnpm run miniprogram:sync` 生成到 `miniprogram/shared/` |
| 质量 | ESLint 9 flat config、TypeScript strict、vitest、Prettier、pnpm workspace |

## 架构

```
[微信小程序] ── services/* → callApi → wx.cloud.callFunction({ name: 'api' })
                                          ↓  lib/entry.ts 归一为伪 HTTP 请求 /api/<domain>/<action>
                                     [api 云函数：13 域路由 + services + RPC]
                                          ↓
                                  [CloudBase PostgreSQL]  ← migrations + seeds
                                          ↑
[pg_cron / tencentdb_scf] ─每分钟→ [jobs 云函数：月结/过期/对账/AI 恢复/订阅发放]
```

- **api** 承载全部业务路由（family、auth、point、exchange、quota、task、billing、admin、privacy、stumark、weekly、library 等），统一六字段响应包络，异常不回显堆栈。
- **jobs** 为普通事件函数，调度事件由 PostgreSQL 发起；任务锁与配额/熔断状态落在 `cloudbaseone_kv`。
- **数据隔离**：服务端按 family / child 范围校验，JWT 携带可见孩子集合；越权返回 NOT_FOUND 不泄露资源存在。

## 目录结构

```
.
├── cloudfunctions/
│   ├── api/                  # 唯一业务云函数：lib/ middleware/ routes/ services/
│   └── jobs/                 # 唯一定时任务云函数
├── cloudbase/
│   ├── migrations/           # PostgreSQL 版本化迁移（24 个）
│   └── seeds/                # 幂等种子数据（5 个）
├── miniprogram/
│   ├── pages/                # 主包 8 页：onboarding、child-login、home、task/{list,edit,detail}、points、mine
│   ├── packages/
│   │   ├── pkg-admin/        # 家长中心分包：children、bind-child、rules、membership、orders、credits、ai-usage、audit、privacy、help、agreement
│   │   ├── pkg-share/        # 分享卡分包：share/card
│   │   ├── pkg-stumark/      # 学习中心分包：lesson、preview、note、quiz、weekly
│   │   └── pkg-tools/        # 题库分包：library
│   ├── components/           # 8 个业务组件
│   ├── services/             # 唯一云函数调用出口 api.ts + 各域封装
│   ├── store/session.ts      # 会话与权限判断 can()
│   └── shared/               # 由 packages/ 同步生成，勿手工修改
├── packages/
│   ├── shared-types/         # API/权限/实体/领域类型
│   └── shared-utils/         # 积分、点数、日期、周报纯函数
├── __tests__/unit/           # vitest 单元测试
└── scripts/                  # 共享代码同步、调度配置等脚本
```

## 本地开发

```bash
pnpm install
pnpm lint                      # ESLint 9 全量检查
pnpm typecheck                 # 云函数与公共包类型检查
pnpm typecheck:miniprogram     # 小程序类型检查
pnpm test                      # vitest run
pnpm run miniprogram:sync      # 同步 packages/ 到 miniprogram/shared/
pnpm run miniprogram:sync:check
pnpm run cloudbase:check       # cbf check
pnpm run cloudbase:verify      # cbf verify
```

微信开发者工具打开 `miniprogram/` 目录，执行「工具 → 构建 npm」，确认 `miniprogram/utils/config.ts` 的 `CLOUD_ENV_ID` 与目标环境一致。后端部署见 `cloudbase/README.md` 与各云函数 README。

## 安全设计

- SQL 全参数化，经 PostgreSQL RPC 白名单访问；服务端按家庭/孩子范围隔离，禁止前端拼路径。
- JWT 失效（停用、`token_version` 变更）即时拒绝；孩子 PIN 失败锁定与限流；代写票据短期有效并记录 `acted_by` 审计。
- 云函数统一入口归一异常，不向客户端回显堆栈；响应 DTO 白名单；日志脱敏。
- AI 调用按点数账本预扣与退回，批次 FIFO、日终对账；内容安全检测与 AI 生成内容标识。
- 前端不硬编码任何密钥；环境变量收口在云函数 `lib/config.ts`，`.env` 不入库。

## 许可

UNLICENSED
