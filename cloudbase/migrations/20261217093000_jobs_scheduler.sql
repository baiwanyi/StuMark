-- 定时任务调度迁移：安装 PostgreSQL 扩展并创建 jobs 调度函数与 pg_cron 任务。
-- jobs 为普通 Event 云函数（CBF 后端不支持定时触发器），由 tencentdb_scf 向 /v1/functions/jobs POST Timer 事件触发。
-- tencentdb_scf 的 CloudBase 环境 ID 与 API Key 由 scripts/cloudbase/setup-jobs-scheduler.ts 配置，不写入迁移 SQL。
-- 关键约束：pg_cron 调度表达式须使用 5 字段标准 cron 或 N seconds/minutes/hours/days 间隔语法；
-- 6 字段表达式（如 */5 * * * * *）实测不会触发。

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS tencentdb_scf;

CREATE OR REPLACE FUNCTION public.cb_dispatch_jobs()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
BEGIN
    PERFORM tencentdb_scf.tencentdb_scf_post(
        path := '/v1/functions/jobs',
        headers := '{}'::jsonb,
        body := json_build_object(
            'Type', 'Timer',
            'TriggerName', 'jobs-every-minute',
            'Time', to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
            'Message', ''
        )::text,
        sync := false,
        timeout_milliseconds := 120000
    );
END;
$function$;

REVOKE ALL ON FUNCTION public.cb_dispatch_jobs() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cb_dispatch_jobs() TO service_role;

-- pg_cron 5 字段标准 cron：每分钟触发一次；同名任务再次登记时更新表达式
SELECT cron.schedule('jobs-every-minute', '* * * * *', 'SELECT public.cb_dispatch_jobs()');
