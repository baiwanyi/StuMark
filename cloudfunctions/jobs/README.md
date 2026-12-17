# jobs（唯一定时任务函数）

定时任务统一入口，普通事件函数（不声明 `timer` 触发器）。CBF 后端不支持定时触发器，由 CloudBase PostgreSQL 的 `pg_cron + tencentdb_scf` 每分钟调用云函数 HTTP API `/v1/functions/jobs`，传入 Timer 形态事件。

## 输入事件

```json
{
    "Type": "Timer",
    "TriggerName": "jobs-every-minute",
    "Time": "2026-12-17T09:00:00Z",
    "Message": ""
}
```

入口使用框架 `normalizeTimerEvent` 归一事件，经 `createScheduler` 做时间窗口判定、时间片认领与单任务失败隔离。

## 输出

成功返回调度摘要（`triggerName` / `scheduledAt` / `durationMs` / `results` / `ok`）；事件非法时返回 `{ ok: false, error }`，不抛到平台。

## 约束

- 入口不读取 `process.env`；后续接入数据库与业务配置时在 `lib/config.ts` 统一收口并同步 `function.config.ts` 的 `envKeys`。
- 当前 `heartbeat` 任务与内存锁仅用于 Gate 0 骨架验证；S1 替换为 PG 分布式锁与 `monthlySettle`、`pointExpire`、`creditReconcile` 等真实任务。
- 调度迁移见 `cloudbase/migrations/`；`tencentdb_scf` 环境与 API Key 由 `scripts/cloudbase/setup-jobs-scheduler.ts` 配置，不写入迁移 SQL。
