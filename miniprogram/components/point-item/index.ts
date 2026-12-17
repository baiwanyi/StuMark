/**
 * 积分项组件：展示单条成长积分流水的标题、增减值与时间，供积分页列表复用。
 * 复用约定：父组件传入 title / amount / timeText；正负样式由 amount 决定。
 * 关键约束：只做展示，不计算余额、不发起请求。
 */
Component({
    properties: {
        title: { type: String, value: '' },
        amount: { type: Number, value: 0 },
        timeText: { type: String, value: '' },
    },
})
