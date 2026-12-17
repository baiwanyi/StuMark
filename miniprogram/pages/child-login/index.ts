/**
 * 孩子端登录页：两步流程——先输入家庭码解析孩子，再选择孩子并输入 6 位 PIN 登录。
 * 复用约定：家庭码解析与 PIN 登录经 services/family 与 services/auth；API 错误直接展示服务端中文消息。
 * 关键约束：家庭码与孩子归属由服务端裁决；PIN 不持久化、不回显；成功后跳首页并写孩子会话标记；
 * 冷启动因孩子标记不走家长静默恢复，需重新输入 PIN。
 */
import { ApiClientError } from '../../services/api'
import { loginByPin } from '../../services/auth'
import { resolveChildren, type ResolvedChild } from '../../services/family'

interface InputEvent {
    readonly detail: { readonly value: string }
}

/** 登录步骤 */
type Step = 'code' | 'pin'

Page({
    data: {
        title: '孩子登录',
        step: 'code' as Step,
        familyCode: '',
        children: [] as readonly ResolvedChild[],
        selectedChildId: 0,
        pin: '',
        isSubmitting: false,
        errorMessage: '',
    },
    onFamilyCodeChange(event: InputEvent): void {
        this.setData({ familyCode: event.detail.value.trim() })
    },
    async onResolveCode(): Promise<void> {
        if (this.data.familyCode.length === 0) {
            this.setData({ errorMessage: '请输入家庭码' })
            return
        }
        this.setData({ isSubmitting: true, errorMessage: '' })
        try {
            const result = await resolveChildren(this.data.familyCode)
            const withPin = result.children.filter((item): boolean => item.hasPin)
            if (withPin.length === 0) {
                this.setData({ errorMessage: '该家庭暂无已设置 PIN 的孩子，请联系家长' })
                return
            }
            this.setData({ step: 'pin', children: withPin, selectedChildId: withPin[0]?.childProfileId ?? 0 })
        } catch (error) {
            this.setData({ errorMessage: error instanceof ApiClientError ? error.message : '家庭码解析失败' })
        } finally {
            this.setData({ isSubmitting: false })
        }
    },
    onSelectChild(event: { readonly currentTarget: { readonly dataset: Record<string, unknown> } }): void {
        const id = event.currentTarget.dataset['childId']
        if (typeof id === 'number') this.setData({ selectedChildId: id, pin: '' })
    },
    onPinChange(event: InputEvent): void {
        this.setData({ pin: event.detail.value })
    },
    onBack(): void {
        this.setData({ step: 'code', pin: '', errorMessage: '' })
    },
    async onLogin(): Promise<void> {
        if (this.data.selectedChildId <= 0 || !/^\d{6}$/.test(this.data.pin)) {
            this.setData({ errorMessage: '请选择孩子并输入 6 位 PIN' })
            return
        }
        this.setData({ isSubmitting: true, errorMessage: '' })
        try {
            await loginByPin({
                familyCode: this.data.familyCode,
                childProfileId: this.data.selectedChildId,
                pin: this.data.pin,
            })
            wx.reLaunch({ url: '/pages/home/index' })
        } catch (error) {
            this.setData({ errorMessage: error instanceof ApiClientError ? error.message : '登录失败' })
        } finally {
            this.setData({ isSubmitting: false })
        }
    },
})
