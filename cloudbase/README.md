# cloudbase（数据库迁移与初始化）

本目录存放 CloudBase PostgreSQL 的迁移脚本与种子数据，目录名遵循官方 CLI/MCP 默认约定（`cloudbase/migrations`）。

## 迁移执行

- 本地校验：`pnpm exec cbf pg check`（CI 门禁，问题退出码 4）与 `pnpm exec cbf pg list`。
- 云端执行：`tcb db pg migration up -e <envId>` 或 MCP `managePgDatabase` 的 `applyMigration` / `listMigrations`。
- 结构变更前先备份；只做加法迁移；禁止在控制台直接执行 DDL 绕过迁移。

## 命名规则

- 文件名：`<14 位 UTC 时间戳>_<snake_case 名称>.sql`，名称仅小写字母与下划线。
- 已应用的迁移文件不可修改；需要修正时新增更高版本号的迁移文件。

## 当前迁移

| 版本 | 名称 | 说明 |
| --- | --- | --- |
| `20261217093000` | `jobs_scheduler` | 安装 `pgcrypto`/`pg_cron`/`tencentdb_scf`，创建 `cb_dispatch_jobs()` 调度函数与每分钟 cron 任务 |
| `20261217100000` | `identity` | 身份与权限：families/members/child_profiles/绑定/家庭码/邀请/会话/同意留痕/审计，及 `cb_touch_updated_at()` 触发器 |
| `20261217101000` | `credit` | 账本：credit_accounts/ledger/batches/price_list、subscriptions/orders/plans/credit_packs/refunds |
| `20261217102000` | `task_point` | 作业/提交/AI 评分、积分流水/兑换/预支/月结、规则配置、AI 用量、作业对话 |
| `20261217103000` | `ai_task` | AI 异步任务 ai_tasks 与系统开关 system_flags |
| `20261217104000` | `business_rpc` | 业务查询/写入 RPC：身份解析与注册、孩子、积分/月结、兑换/预支、点数余额/流水/价目 |
| `20261217105000` | `jobs_tasks` | 定时任务 RPC：月度结算、点数批次过期、账务对账 |
| `20261217110000` | `framework_kv` | 框架 KV 基础设施：cloudbaseone_kv 建表 + cb_kv_* 基础 RPC + 响应包装 RPC（逐字取自框架迁移，jobs 任务锁与幂等/配额/熔断状态依赖） |
| `20261217120000` | `learning_tables` | P1 业务表：周报、学习中心（课程/预习/心得/课堂问答/测验）、题库、字帖语料；ai_tasks 补 result 列 |
| `20261217121000` | `learning_rpc` | P1 参数化 RPC：周报 CRUD/对话、课程/预习/心得/测验、题库浏览、AI 任务领取/完成/失败/查询 |

## 种子数据

`seeds/` 下按编号执行，全部 `ON CONFLICT DO NOTHING` 幂等：

| 编号 | 名称 | 说明 |
| --- | --- | --- |
| `0001` | `plans` | 免费/标准/专业套餐初始价目 |
| `0002` | `credit_prices` | 功能点数价目表 v1（写入 `credit_price_list`） |
| `0003` | `credit_packs` | 积分包 S/M/L |
| `0004` | `system_flags` | AI/支付/降级开关与每日预算默认值 |

## 定时调度配置

`tencentdb_scf` 需要配置 CloudBase 环境 ID 与 API Key 才能调用云函数网关（API Key 不写入迁移 SQL）：

```bash
pnpm run cloudbase:setup-scheduler          # dry-run，仅打印计划
pnpm run cloudbase:setup-scheduler -- --apply  # 写入配置并校验 cron 任务
```

`jobs` 云函数为普通 Event 函数，调度函数构造与框架 `normalizeTimerEvent` 对齐的 Timer 事件，经 `/v1/functions/jobs` 异步调用。
