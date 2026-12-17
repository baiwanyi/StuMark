/**
 * 家长中心-隐私与数据：导出数据、同意管理、删除数据与注销账号。
 * 复用约定：数据经 services/privacy，版本回退复用 services/auth 的 PRIVACY_VERSION；不可逆操作均二次确认。
 * 关键约束：注销仅 owner 可见且不可恢复；成功后清空会话并重新引导，页面不缓存导出数据副本。
 */
import { waitForBootstrapped } from '../../../app'
import { PRIVACY_VERSION } from '../../../services/auth'
import {
    closeMyAccount, deleteMyData, exportMyData, listConsents, withdrawConsent, type ConsentItem,
} from '../../../services/privacy'
import { getSession, resetSession } from '../../../store/session'

/** 同意类型展示名称 */
const CONSENT_LABELS: Readonly<Record<string, string>> = {
    privacy_policy: '隐私政策',
    children_rules: '儿童个人信息处理规则',
    ai_processing: 'AI 处理',
    wechat_child_login: '微信儿童登录',
    credit_terms: '消费积分规则',
    membership_agreement: '会员服务协议',
}

/** 同意状态展示项 */
interface ConsentView extends ConsentItem {
    readonly label: string
    readonly stateText: string
    readonly createdText: string
}

/** 弹出二次确认并返回用户选择 */
function confirmAction(title: string, content: string): Promise<boolean> {
    return new Promise((resolve): void => {
        wx.showModal({
            title,
            content,
            success: (result): void => { resolve(result.confirm) },
            fail: (): void => { resolve(false) },
        })
    })
}

/** 把同意记录转为展示项 */
function toConsentView(item: ConsentItem): ConsentView {
    const created = typeof item.createdAt === 'string' ? item.createdAt.slice(0, 10) : ''
    return {
        ...item,
        label: CONSENT_LABELS[item.consentType] ?? item.consentType,
        stateText: item.action === 'grant' ? '已同意' : '已撤回',
        createdText: created,
    }
}

/** 从点击事件读取字符串参数 */
function readDatasetString(value: unknown): string {
    return typeof value === 'string' ? value : ''
}

Page({
    data: {
        title: '隐私与数据',
        isOwner: false,
        consents: [] as ConsentView[],
        isLoading: false,
        busy: false,
        errorMessage: '',
    },
    async onLoad(): Promise<void> {
        await waitForBootstrapped()
        this.setData({ isOwner: getSession().role === 'owner' })
        await this.loadConsents()
    },
    async loadConsents(): Promise<void> {
        this.setData({ isLoading: true, errorMessage: '' })
        try {
            const result = await listConsents()
            this.setData({ consents: result.items.map(toConsentView) })
        } catch (error) {
            this.setData({ errorMessage: error instanceof Error ? error.message : '同意记录加载失败' })
        } finally {
            this.setData({ isLoading: false })
        }
    },
    onRetry(): void {
        void this.loadConsents()
    },
    async onExport(): Promise<void> {
        this.setData({ busy: true })
        try {
            const result = await exportMyData()
            if (!result.found) {
                wx.showToast({ title: '家庭不存在', icon: 'none' })
                return
            }
            const groupCount = Object.keys(result.data).length
            await new Promise<void>((resolve, reject): void => {
                wx.setClipboardData({
                    data: JSON.stringify(result.data),
                    success: (): void => { resolve() },
                    fail: (): void => { reject(new Error('复制失败，请重试')) },
                })
            })
            wx.showToast({ title: `已复制 ${groupCount} 类数据`, icon: 'success' })
        } catch (error) {
            wx.showToast({ title: error instanceof Error ? error.message : '导出失败', icon: 'none' })
        } finally {
            this.setData({ busy: false })
        }
    },
    onWithdraw(event: { readonly currentTarget: { readonly dataset: Record<string, unknown> } }): void {
        const consentType = readDatasetString(event.currentTarget.dataset['consentType'])
        const policyVersion = readDatasetString(event.currentTarget.dataset['policyVersion']) || PRIVACY_VERSION
        void this.doWithdraw(consentType, policyVersion)
    },
    async doWithdraw(consentType: string, policyVersion: string): Promise<void> {
        if (consentType.length === 0) return
        const confirmed = await confirmAction('撤回同意', '撤回后相关处理将停止，不影响撤回前已进行的操作。确认撤回？')
        if (!confirmed) return
        try {
            const result = await withdrawConsent(consentType, policyVersion)
            wx.showToast({ title: result.changed ? '已撤回' : '撤回失败', icon: result.changed ? 'success' : 'none' })
            if (result.changed) {
                await this.loadConsents()
            }
        } catch (error) {
            wx.showToast({ title: error instanceof Error ? error.message : '撤回失败', icon: 'none' })
        }
    },
    async onDeleteData(): Promise<void> {
        const confirmed = await confirmAction('删除数据', '将删除家庭名下全部业务数据且不可恢复，账号与家庭关系保留。确认删除？')
        if (!confirmed) return
        try {
            const result = await deleteMyData()
            wx.showToast({ title: result.done ? '已删除' : '删除失败', icon: result.done ? 'success' : 'none' })
            if (result.done) {
                await this.loadConsents()
            }
        } catch (error) {
            wx.showToast({ title: error instanceof Error ? error.message : '删除失败', icon: 'none' })
        }
    },
    async onCloseAccount(): Promise<void> {
        const confirmed = await confirmAction('注销账号', '将删除家庭身份与全部数据，操作不可恢复。确认注销？')
        if (!confirmed) return
        try {
            const result = await closeMyAccount()
            if (!result.done) {
                wx.showToast({ title: '注销失败', icon: 'none' })
                return
            }
            resetSession()
            wx.reLaunch({ url: '/pages/onboarding/index' })
        } catch (error) {
            wx.showToast({ title: error instanceof Error ? error.message : '注销失败', icon: 'none' })
        }
    },
})
