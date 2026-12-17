/**
 * 跨端成长积分纯函数：积分数量校验与流水合计，不依赖数据库与运行环境。
 * 复用约定：积分以非负安全整数表示；凭证与账本写入仍由云函数服务端完成。
 * 关键约束：不在此实现等级、时区或兑换公式；业务规则调整需同步服务端与单测。
 */

/** 判断是否合法积分数量（非负安全整数） */
export function isValidPointsAmount(value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

/** 汇总积分流水金额 */
export function sumPointAmounts(records: readonly { readonly amount: number }[]): number {
    return records.reduce((total, record) => total + record.amount, 0)
}
