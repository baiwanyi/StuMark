/**
 * 分享卡预览页：用 Canvas 2D 绘制成长积分分享卡，支持保存到相册与系统分享菜单。
 * 复用约定：数据来源经 services/points 的月度汇总，页面不直接调用云函数；卡片容器复用 share-card 组件预览态。
 * 关键约束：卡片不含价格、购买链接、二维码与支付引导；顶部展示「AI 生成内容已标注」合规标识；
 * 画布节点按 2d 类型获取，保存相册需用户授权，失败只提示不伪造成功。
 */
import { waitForBootstrapped } from '../../../../app'
import { getMonthSummary } from '../../../../services/points'
import { maskName } from '../../../../shared/utils/format'

/** 画布逻辑尺寸 */
const CARD_WIDTH = 600
const CARD_HEIGHT = 800
/** 设备像素比上限，避免超大画布 */
const MAX_DPR = 3

interface CardQuery {
    readonly type?: string
    readonly name?: string
}

Page({
    data: {
        title: '成长分享卡',
        displayName: '',
        summaryText: '',
        canvasReady: false,
        tempFilePath: '',
    },
    async onLoad(query: CardQuery): Promise<void> {
        await waitForBootstrapped()
        const name = query.name ?? '同学'
        this.setData({ displayName: maskName(name) })
        try {
            const summary = await getMonthSummary()
            this.setData({
                summaryText: `${summary.month} 本月 +${summary.totalEarn} / -${summary.totalDeduct}，当前 ${summary.balance} 分`,
            })
        } catch {
            this.setData({ summaryText: '成长积分记录' })
        }
    },
    onReady(): void {
        void this.drawCard()
    },
    /** 获取 2d 画布节点并绘制卡片 */
    async drawCard(): Promise<void> {
        const node = await this.queryCanvas()
        if (node === null) return
        const dpr = Math.min(wx.getWindowInfo().pixelRatio || 1, MAX_DPR)
        node.width = CARD_WIDTH * dpr
        node.height = CARD_HEIGHT * dpr
        const ctx = node.getContext('2d')
        ctx.scale(dpr, dpr)
        this.paint(ctx)
        this.setData({ canvasReady: true })
    },
    /** 查询画布节点 */
    queryCanvas(): Promise<WechatMiniprogram.Canvas | null> {
        return new Promise((resolve): void => {
            wx.createSelectorQuery()
                .in(this)
                .select('#card')
                .fields({ node: true, size: true })
                .exec((res): void => {
                    const first = res[0] as { node?: WechatMiniprogram.Canvas } | undefined
                    resolve(first?.node ?? null)
                })
        })
    },
    /** 绘制卡片内容：渐变背景、标题、积分、合规标识 */
    paint(ctx: WechatMiniprogram.CanvasRenderingContext.CanvasRenderingContext2D): void {
        const gradient = ctx.createLinearGradient(0, 0, CARD_WIDTH, CARD_HEIGHT)
        gradient.addColorStop(0, '#2D6CDF')
        gradient.addColorStop(1, '#6B4EFF')
        ctx.fillStyle = gradient
        ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT)

        ctx.fillStyle = '#FFFFFF'
        ctx.font = 'bold 44px sans-serif'
        ctx.fillText('学迹 · 成长记录', 48, 100)
        ctx.font = '32px sans-serif'
        ctx.fillText(`${this.data.displayName} 的成长积分`, 48, 260)
        ctx.font = 'bold 72px sans-serif'
        ctx.fillText(`${this.data.summaryText}`, 48, 380, CARD_WIDTH - 96)

        ctx.fillStyle = 'rgba(255,255,255,0.85)'
        ctx.font = '24px sans-serif'
        ctx.fillText('AI 生成内容已标注 · 仅记录成长，不含价格与支付信息', 48, CARD_HEIGHT - 60, CARD_WIDTH - 96)
    },
    /** 导出临时图片路径 */
    async exportImage(): Promise<string> {
        if (!this.data.canvasReady) await this.drawCard()
        return new Promise((resolve, reject): void => {
            wx.canvasToTempFilePath({
                canvasId: 'card',
                success: (res): void => resolve(res.tempFilePath),
                fail: (): void => reject(new Error('生成图片失败')),
            }, this)
        })
    },
    async onSave(): Promise<void> {
        try {
            const path = await this.exportImage()
            await wx.saveImageToPhotosAlbum({ filePath: path })
            wx.showToast({ title: '已保存到相册', icon: 'success' })
        } catch (error) {
            wx.showToast({ title: error instanceof Error ? error.message : '保存失败', icon: 'none' })
        }
    },
    async onShare(): Promise<void> {
        try {
            const path = await this.exportImage()
            await wx.showShareImageMenu({ path })
        } catch (error) {
            wx.showToast({ title: error instanceof Error ? error.message : '分享失败', icon: 'none' })
        }
    },
})
