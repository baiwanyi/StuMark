/**
 * AI 调用前费用确认：查询当前余额与生效价目，弹窗展示预计消耗并等待用户确认。
 * 复用约定：余额与价目经 services/points 的 getCreditBalance/listPrices；确认弹窗用 Promise 化 wx.showModal。
 * 关键约束：价格以服务端当前生效价目为准，不硬编码；余额不足或价目查询失败时阻止执行；
 * 本确认不替代后端预扣校验，并发下余额可能变化，仍以后端 QUOTA_EXCEEDED 为准。
 */
import { getCreditBalance, listPrices } from './points'

/** 弹出二次确认并返回用户选择 */
function confirmModal(title: string, content: string): Promise<boolean> {
    return new Promise((resolve): void => {
        wx.showModal({
            title,
            content,
            confirmText: '确认执行',
            cancelText: '取消',
            success: (result): void => { resolve(result.confirm) },
            fail: (): void => { resolve(false) },
        })
    })
}

/**
 * 确认 AI 调用费用：展示本次预计消耗与当前余额，余额不足时阻止执行。
 * 参数 label 为动作中文名（如「测验批改」），actionCode 对应价目表的 actionCode。
 */
export async function confirmAiCost(actionCode: string, label: string, note = ''): Promise<boolean> {
    try {
        const [balance, prices] = await Promise.all([getCreditBalance(), listPrices()])
        const price = prices.items.find((item): boolean => item.actionCode === actionCode)
        const cost = price?.creditCost ?? 0
        if (balance.balance < cost) {
            await confirmModal(
                '点数不足',
                `本次${label}预计消耗 ${cost} 点，当前余额 ${balance.balance} 点。请先到「我的额度」补充点数后再试。`,
            )
            return false
        }
        return await confirmModal(
            '确认消耗点数',
            `本次${label}预计消耗 ${cost} 点，当前余额 ${balance.balance} 点。${note}确认执行？`,
        )
    } catch {
        wx.showToast({ title: '无法获取点数信息，请稍后重试', icon: 'none' })
        return false
    }
}
