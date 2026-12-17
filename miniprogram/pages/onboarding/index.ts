/**
 * 启动引导页：填写昵称并勾选协议后调用 bootstrap 完成家庭创建或幂等登录。
 * 复用约定：表单校验复用 shared/utils/format，登录经 services/auth 写入会话；页面只收集与校验输入。
 * 关键约束：必须填写昵称并勾选协议才允许提交；家庭名由服务端以昵称初始化；令牌只在登录成功后由服务层写入内存会话。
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
    async onSubmit(): Promise<void> {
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
        try {
            await bootstrap({ nickname: this.data.nickname })
            wx.reLaunch({ url: '/pages/home/index' })
        } catch (error) {
            const message = error instanceof ApiClientError ? error.message : '登录失败，请稍后重试'
            wx.showToast({ title: message, icon: 'none' })
        } finally {
            this.setData({ isSubmitting: false })
        }
    },
})
