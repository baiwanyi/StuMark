# api（唯一业务 Web 函数）

统一业务出口，挂载前缀 `/api`，承载全部业务路由与支付回调。Gate 0 仅包含连通性骨架，S1 按域拆分路由与服务。

## 路由

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/ping` | 连通性检查，返回 `{ pong, serverTime, serverTimeIso }` |

## 调用形态

- 网关/Web 直连：`GET https://<域名>/api/ping`，请求路径自动剥掉 `/api` 前缀后匹配路由。
- 小程序 `wx.cloud.callFunction`：入参 `{ domain, action, payload }` 由 `lib/entry.ts` 归一为伪 HTTP 事件（`POST /api/<domain>/<action>`）；已含 `httpMethod`/`path` 的伪 HTTP 事件原样透传。两条链路共用同一路由表。

## 约定

- 入口不直接读取 `process.env`，环境变量统一收口到 `lib/config.ts`（S1 增加）。
- 响应使用框架六字段包络，错误归一不回显堆栈或上游原文。
- 共享类型与纯函数分别从 `@shared-types/*`、`@shared-utils/*` 导入。
