/**
 * 积分页：展示成长积分环与积分流水列表的页面骨架，流水接口在 S3 接入。
 * 复用约定：积分环展示复用 point-ring 组件，空列表使用 empty-state 组件。
 * 关键约束：页面不直接调用云函数；手动加扣与兑换入口按权限显隐在 S3 接入。
 */
Page({
    data: {
        totalPoints: 0,
        records: [] as unknown[],
    },
})
