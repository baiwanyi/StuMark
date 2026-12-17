/**
 * 启动引导页：填写昵称并分别勾选四份协议后调用 bootstrap 完成家庭创建或幂等登录。
 * 复用约定：表单校验复用 shared/utils/format，登录经 services/auth 写入会话；页面只收集与校验输入。
 * 关键约束：四份协议分别勾选、不可默认勾选；提交时全部同意才允许注册；协议名可点击查看，正文待法务定稿。
 */
import { ApiClientError } from '../../services/api'
import { bootstrap } from '../../services/auth'
import { isNonEmptyString } from '../../shared/utils/format'

interface InputChangeEvent {
    readonly detail: {
        readonly value: string
    }
}

interface ConsentChangeEvent {
    readonly detail: {
        readonly value: readonly string[]
    }
}

/** 四份协议勾选项与查看入口 */
const AGREEMENT_ITEMS = [
    { key: 'privacyPolicy', label: '《隐私政策》', type: 'privacy_policy' },
    { key: 'childrenRules', label: '《儿童个人信息处理规则》', type: 'children_rules' },
    { key: 'creditTerms', label: '《消费积分规则》', type: 'credit_terms' },
    { key: 'membershipAgreement', label: '《会员服务协议》', type: 'membership_agreement' },
] as const

Page({
    data: {
        familyName: '',
        nickname: '',
        agreed: [] as string[],
        allAgreed: false,
        agreementItems: AGREEMENT_ITEMS,
        isSubmitting: false,
    },
    onFamilyNameChange(event: InputChangeEvent): void {
        this.setData({ familyName: event.detail.value })
    },
    onNicknameChange(event: InputChangeEvent): void {
        this.setData({ nickname: event.detail.value })
    },
    onConsentChange(event: ConsentChangeEvent): void {
        const agreed = [...event.detail.value]
        this.setData({ agreed, allAgreed: agreed.length === AGREEMENT_ITEMS.length })
    },
    onOpenAgreement(event: { readonly currentTarget: { readonly dataset: Record<string, unknown> } }): void {
        const type = event.currentTarget.dataset['type']
        if (typeof type !== 'string' || type.length === 0) return
        wx.navigateTo({ url: `/packages/pkg-admin/agreement/index?type=${type}` })
    },
    async onSubmit(): Promise<void> {
        if (!isNonEmptyString(this.data.familyName)) {
            wx.showToast({ title: '请填写家庭名称', icon: 'none' })
            return
        }
        if (!isNonEmptyString(this.data.nickname)) {
            wx.showToast({ title: '请填写你的昵称', icon: 'none' })
            return
        }
        if (!this.data.allAgreed) {
            wx.showToast({ title: '请阅读并同意全部协议', icon: 'none' })
            return
        }
        this.setData({ isSubmitting: true })
        try {
            await bootstrap({
                nickname: this.data.nickname,
                consents: {
                    privacyPolicy: true,
                    childrenRules: true,
                    creditTerms: true,
                    membershipAgreement: true,
                },
            })
            wx.reLaunch({ url: '/pages/home/index' })
        } catch (error) {
            const message = error instanceof ApiClientError ? error.message : '登录失败，请稍后重试'
            wx.showToast({ title: message, icon: 'none' })
        } finally {
            this.setData({ isSubmitting: false })
        }
    },
})
