/**
 * 家长中心-绑定孩子：通过已有 family/child-add 接口添加孩子档案，生成档案 ID 供后续登录绑定。
 * 复用约定：写操作经 services/family 的 addChild；请求标识复用 utils/request-id；档案 ID 用时间戳生成正整数。
 * 关键约束：昵称必填、年级可选；服务端做家长角色与家庭归属校验；扫码绑定能力待平台侧开放后启用。
 */
import { waitForBootstrapped } from '../../../app'
import { addChild } from '../../../services/family'
import { isNonEmptyString } from '../../../shared/utils/format'

interface InputChangeEvent {
    readonly detail: { readonly value: string }
}

/** 生成正整数档案 ID：时间戳毫秒，足够家庭内唯一 */
function nextChildId(): number {
    return Date.now()
}

Page({
    data: {
        title: '绑定孩子',
        nickname: '',
        grade: '',
        isSubmitting: false,
    },
    async onLoad(): Promise<void> {
        await waitForBootstrapped()
    },
    onNicknameChange(event: InputChangeEvent): void {
        this.setData({ nickname: event.detail.value })
    },
    onGradeChange(event: InputChangeEvent): void {
        this.setData({ grade: event.detail.value })
    },
    async onAdd(): Promise<void> {
        if (!isNonEmptyString(this.data.nickname)) {
            wx.showToast({ title: '请填写孩子昵称', icon: 'none' })
            return
        }
        this.setData({ isSubmitting: true })
        try {
            const result = await addChild(
                this.data.nickname.trim(),
                this.data.grade.trim(),
                nextChildId(),
            )
            wx.showToast({ title: '已添加', icon: 'success' })
            this.setData({ nickname: '', grade: '' })
            wx.navigateTo({ url: `/packages/pkg-admin/children/index?highlight=${result.childId}` })
        } catch (error) {
            wx.showToast({ title: error instanceof Error ? error.message : '添加失败', icon: 'none' })
        } finally {
            this.setData({ isSubmitting: false })
        }
    },
})
