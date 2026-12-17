/**
 * 启动引导页：首次进入时创建家庭并勾选协议，后端接口在 S1 接入。
 * 复用约定：表单校验复用同步生成的 shared/utils/format；页面只负责收集与校验输入。
 * 关键约束：必须填写家庭名称、昵称并勾选协议后才允许提交；不在此保存本地会话。
 */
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

Page({
    data: {
        familyName: '',
        nickname: '',
        isConsented: false,
        isSubmitting: false,
    },
    onFamilyNameChange(event: InputChangeEvent): void {
        this.setData({ familyName: event.detail.value })
    },
    onNicknameChange(event: InputChangeEvent): void {
        this.setData({ nickname: event.detail.value })
    },
    onConsentChange(event: ConsentChangeEvent): void {
        this.setData({ isConsented: event.detail.value.includes('agreed') })
    },
    onSubmit(): void {
        if (!isNonEmptyString(this.data.familyName)) {
            wx.showToast({ title: '请填写家庭名称', icon: 'none' })
            return
        }
        if (!isNonEmptyString(this.data.nickname)) {
            wx.showToast({ title: '请填写你的昵称', icon: 'none' })
            return
        }
        if (!this.data.isConsented) {
            wx.showToast({ title: '请先阅读并同意协议', icon: 'none' })
            return
        }
        this.setData({ isSubmitting: true })
        wx.showToast({ title: '创建家庭接口将在 S1 接入', icon: 'none' })
        this.setData({ isSubmitting: false })
    },
})
