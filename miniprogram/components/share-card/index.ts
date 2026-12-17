/**
 * 分享卡容器组件：承载作业/积分分享卡的预览区域，供分享页与分享分包复用。
 * 复用约定：父组件通过默认 slot 传入卡片主体内容，标题与副标题由属性提供。
 * 关键约束：不包含价格、购买入口与二维码；画布导出逻辑在 S3 接入。
 */
Component({
    properties: {
        title: { type: String, value: '' },
        subtitle: { type: String, value: '' },
    },
})
