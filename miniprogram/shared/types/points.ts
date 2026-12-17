/**
 * 跨端成长积分类型：积分记录与余额 DTO，字段与服务端输出白名单保持一致。
 * 复用约定：仅声明类型，不包含计算逻辑；纯规则放 @shared-utils/points。
 * 关键约束：金额一律使用非负安全整数；客户端不得据此直接修改余额。
 */

/** 成长积分记录类型 */
export type PointRecordType = 'task_reward' | 'manual_add' | 'exchange' | 'advance' | 'repay' | 'month_settle'

/** 成长积分记录视图 */
export interface PointRecordView {
    readonly id: string
    readonly childId: string
    readonly type: PointRecordType
    readonly amount: number
    readonly createdAt: string
}

/** 成长积分余额视图 */
export interface PointBalanceView {
    readonly childId: string
    readonly total: number
    readonly updatedAt: string
}
