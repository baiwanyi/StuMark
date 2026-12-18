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
| `20261217130000` | `task_domain` | S3 作业域：作业/提交/对话补列，任务 CRUD、AI 评分与积分流水 RPC |
| `20261217131000` | `ai_task_recover` | AI 任务恢复：失败重试次数、终态退点与租约回收 RPC |
| `20261217132000` | `task_ai` | 作业 AI：起名/出题/对话回复回写 RPC 与幂等索引 |
| `20261217133000` | `admin_billing_rpc` | S4 商业化与家长中心只读 RPC：套餐/积分包/订单/订阅、审计/用量/选项/孩子状态 |
| `20261217134000` | `privacy_rpc` | 隐私行权 RPC：数据导出、同意查询/撤回、业务数据删除与账号注销 |
| `20261217135000` | `subscription_grant` | 订阅发放 RPC：到期订阅收敛为 expired、按当期发放点数并建 90 天批次（幂等） |
| `20261217140000` | `credit_fifo` | 账本正确性：批次 FIFO 占用/回补分配表、cb_credit_apply 冻结守卫、三方对账告警与冻结扣点 |
| `20261217150000` | `credit_batch_list` | 点数中心批次构成查询 RPC（来源/剩余/到期/即将过期标记） |
| `20261217160000` | `consent_separation` | 四份协议分别同意：扩展 consent_type 枚举、bootstrap 接收四份同意并分别留痕 |
| `20261217170000` | `pin_login` | 孩子 PIN 登录：家庭码解析、PIN 设置、失败锁定、限流计数 RPC |
| `20261217171000` | `family_code_get` | 家长中心读取当前家庭码 RPC |
| `20261217172000` | `family_code_rotate` | 家长轮换家庭码：旧码转 rotated 失效、新码生效、审计留痕 RPC |
| `20261217173000` | `act_as_ticket` | 家长代操作票据：票据表、PIN 定位/签发/校验/撤销 RPC、审计 acted_by 列，隐私删除覆盖 |
| `20261217174000` | `exchange_list` | 兑换记录分页查询 RPC，供积分页展示与撤销入口 |
| `20261217175000` | `admin_options_upsert` | 家长规则写入 RPC：按家庭归属幂等更新选项、成员角色校验与审计留痕 |
| `20261217180000` | `library_hint_cache` | 题库 AI 思路缓存写回 RPC：按家庭+题目写回 answer_hint，供同题命中免扣 |
| `20261217190000` | `order_state` | 订单账务写 RPC：下单/支付置位/幂等发货/退款回收/超时关单与查单扫描 |
| `20261217200000` | `order_query` | 订单状态查询 RPC：按家庭+订单号返回白名单字段，供前端轮询支付结果 |

## 种子数据

`seeds/` 下按编号执行，全部 `ON CONFLICT DO NOTHING` 幂等：

| 编号 | 名称 | 说明 |
| --- | --- | --- |
| `0001` | `plans` | 免费/标准/专业套餐初始价目 |
| `0002` | `credit_prices` | 功能点数价目表 v1（写入 `credit_price_list`） |
| `0003` | `credit_packs` | 积分包 S/M/L |
| `0004` | `system_flags` | AI/支付/降级开关与每日预算默认值 |
| `0005` | `credit_prices_v2` | 价目 v2：补齐 weekly_chat（5 点），包含全部动作的生效版本 |
| `0006` | `credit_prices_v3` | 价目 v3：补齐 preview_analyze(10)/quiz_grade(50)/library_hint(10)/library_paper(60)，完整版本 |

## 定时调度配置

`tencentdb_scf` 需要配置 CloudBase 环境 ID 与 API Key 才能调用云函数网关（API Key 不写入迁移 SQL）：

```bash
pnpm run cloudbase:setup-scheduler          # dry-run，仅打印计划
pnpm run cloudbase:setup-scheduler -- --apply  # 写入配置并校验 cron 任务
```

`jobs` 云函数为普通 Event 函数，调度函数构造与框架 `normalizeTimerEvent` 对齐的 Timer 事件，经 `/v1/functions/jobs` 异步调用。
