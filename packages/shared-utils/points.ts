/**
 * 跨端成长积分纯函数：积分数量校验与流水合计，不依赖数据库与运行环境。
 * 复用约定：积分以非负安全整数表示；凭证与账本写入仍由云函数服务端完成。
 * 关键约束：不在此实现等级、时区或兑换公式；业务规则调整需同步服务端与单测。
 */

/** 评分等级：A+ 至 E */
export type GradeLevel = 'A+' | 'A' | 'B' | 'C' | 'D' | 'E'

/** 等级到成长积分的固定映射：A+ +50、A +20、B +10、C -5、D -10、E -50 */
const GRADE_POINTS: Readonly<Record<GradeLevel, number>> = {
    'A+': 50,
    A: 20,
    B: 10,
    C: -5,
    D: -10,
    E: -50,
}

/** 判断是否合法积分数量（非负安全整数） */
export function isValidPointsAmount(value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

/** 汇总积分流水金额 */
export function sumPointAmounts(records: readonly { readonly amount: number }[]): number {
    return records.reduce((total, record) => total + record.amount, 0)
}

/** 判断未知值是否为合法等级 */
export function isValidGrade(value: unknown): value is GradeLevel {
    return typeof value === 'string' && Object.prototype.hasOwnProperty.call(GRADE_POINTS, value)
}

/** 取等级对应的成长积分变化；非法等级返回 null */
export function pointsForGrade(grade: unknown): number | null {
    return isValidGrade(grade) ? GRADE_POINTS[grade] : null
}
