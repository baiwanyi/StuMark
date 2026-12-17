/**
 * 跨端周报纯规则：SMART 五维完整性校验与 ISO 周次计算，不依赖数据库与运行环境。
 * 复用约定：纯函数、无副作用；入参用与 @shared-types/weekly 对齐的结构化形状，避免跨包导入导致小程序别名解析失败。
 * 关键约束：周次统一按 UTC/ISO-8601 计算（周一为周首、首周含 1 月 4 日），避免服务端与客户端口径漂移。
 */

/** SMART 五维的形状（与 shared-types 的 SmartGoal 对齐） */
export interface SmartLike {
    readonly specific: string
    readonly measurable: string
    readonly achievable: string
    readonly relevant: string
    readonly timeBound: string
}

/** 周报表单的形状（与 shared-types 的 WeeklyForm 对齐，只取校验所需字段） */
interface WeeklyFormLike {
    readonly learned: string
    readonly problems: string
    readonly weakPoints: string
    readonly achievements: string
    readonly smartGoal?: SmartLike | null
}

/** SMART 五维字段名 */
const SMART_KEYS = ['specific', 'measurable', 'achievable', 'relevant', 'timeBound'] as const

/** 判断非空字符串 */
function isFilled(value: string | undefined): boolean {
    return typeof value === 'string' && value.trim().length > 0
}

/** 计算 SMART 完整度（0-100）：五维各占 20 分 */
export function smartGoalScore(goal: SmartLike | undefined | null): number {
    if (goal === undefined || goal === null) return 0
    let filled = 0
    for (const key of SMART_KEYS) {
        if (isFilled(goal[key])) filled += 1
    }
    return filled * 20
}

/** 判断周报表单是否具备提交所需的基本内容（四段描述至少填一段） */
export function isWeeklyFormFilled(form: WeeklyFormLike | undefined | null): boolean {
    if (form === undefined || form === null) return false
    return isFilled(form.learned)
        || isFilled(form.problems)
        || isFilled(form.weakPoints)
        || isFilled(form.achievements)
}

/** 计算 ISO-8601 周所在的 ISO 年份（用于跨年周归年） */
function isoWeekYear(date: Date): number {
    const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()))
    const dayNumber = target.getUTCDay() === 0 ? 7 : target.getUTCDay()
    target.setUTCDate(target.getUTCDate() + 4 - dayNumber)
    return target.getUTCFullYear()
}

/** 计算某时刻的 ISO 周次（1-53） */
export function isoWeekNumber(timestampMs: number): number {
    const date = new Date(timestampMs)
    const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()))
    const dayNumber = target.getUTCDay() === 0 ? 7 : target.getUTCDay()
    target.setUTCDate(target.getUTCDate() + 4 - dayNumber)
    const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1))
    return Math.ceil((((target.getTime() - yearStart.getTime()) / 86_400_000) + 1) / 7)
}

/** 计算某时刻的 ISO 周键（YYYY-Www），供周报唯一性与查询对齐 */
export function isoWeekKey(timestampMs: number): string {
    const week = isoWeekNumber(timestampMs)
    return `${String(isoWeekYear(new Date(timestampMs)))}-W${String(week).padStart(2, '0')}`
}
