/**
 * 家长中心-帮助与反馈：微信内置客服会话入口与常见问题自助指引。
 * 复用约定：客服会话用微信原生 contact 按钮，无需云函数或模板配置；页面不调用业务接口。
 * 关键约束：投诉与举报入口见「我的 → 帮助与反馈」，儿童相关投诉 24 小时内响应；
 * 协议正文入口待法务定稿后接入，本页只放确定性文案，不展示草稿占位内容。
 */
Page({
    data: {
        title: '帮助与反馈',
        faqs: [
            { question: 'AI 点数如何获得？', answer: '订阅套餐按期发放，体验赠送与补偿也会形成点数批次；可在点数中心查看余额与批次构成。' },
            { question: '点数为什么会过期？', answer: '每期发放的点数自发放起最长有效 90 天，到期前会提醒；补充包有效期另计，不因订阅到期清零。' },
            { question: '如何导出或删除我的数据？', answer: '在「我的 → 隐私与数据」中可导出、撤回同意、删除数据或注销账号。' },
        ] as readonly { readonly question: string; readonly answer: string }[],
    },
    onOpenPrivacy(): void {
        wx.navigateTo({ url: '/packages/pkg-admin/privacy/index' })
    },
})
