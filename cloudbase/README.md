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

## 定时调度配置

`tencentdb_scf` 需要配置 CloudBase 环境 ID 与 API Key 才能调用云函数网关（API Key 不写入迁移 SQL）：

```bash
pnpm run cloudbase:setup-scheduler          # dry-run，仅打印计划
pnpm run cloudbase:setup-scheduler -- --apply  # 写入配置并校验 cron 任务
```

`jobs` 云函数为普通 Event 函数，调度函数构造与框架 `normalizeTimerEvent` 对齐的 Timer 事件，经 `/v1/functions/jobs` 异步调用。
