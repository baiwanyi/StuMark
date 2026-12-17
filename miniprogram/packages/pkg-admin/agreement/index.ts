/**
 * 协议页：带 type 展示单份协议，不带 type 展示四份协议目录。
 * 复用约定：协议清单在页面内定义，正文待法务定稿后接入；不新增共享工具、不调用云函数。
 * 关键约束：四份协议分别提供入口，不合并展示；正文未定稿前只展示标题与公示说明，不呈现草稿占位内容。
 */
interface AgreementMeta {
    readonly key: string
    readonly title: string
    readonly description: string
}

const AGREEMENTS: readonly AgreementMeta[] = [
    { key: 'privacy_policy', title: '隐私政策', description: '我们如何收集、使用、存储与保护您和孩子的个人信息。' },
    { key: 'children_rules', title: '儿童个人信息处理规则', description: '不满十四周岁儿童个人信息的处理规则与监护人权利。' },
    { key: 'credit_terms', title: '消费积分规则', description: 'AI 点数的获取、有效期、结转、过期与账务查询规则。' },
    { key: 'membership_agreement', title: '会员服务协议', description: '订阅套餐、发放、退订与双方权利义务。' },
]

Page({
    data: {
        title: '协议详情',
        description: '',
        isKnown: false,
        isList: false,
        agreements: AGREEMENTS,
    },
    onLoad(options: Record<string, string | undefined>): void {
        const type = options['type']
        if (type === undefined || type.length === 0) {
            this.setData({ title: '协议与条款', isList: true, isKnown: true })
            return
        }
        const meta = AGREEMENTS.find((item): boolean => item.key === type)
        if (meta === undefined) {
            this.setData({ title: '协议详情', description: '未找到对应协议。', isList: false, isKnown: false })
            return
        }
        this.setData({
            title: meta.title, description: meta.description, isList: false, isKnown: true,
        })
    },
    onOpenAgreement(event: { readonly currentTarget: { readonly dataset: Record<string, unknown> } }): void {
        const type = event.currentTarget.dataset['type']
        if (typeof type !== 'string' || type.length === 0) return
        wx.navigateTo({ url: `/packages/pkg-admin/agreement/index?type=${type}` })
    },
})
