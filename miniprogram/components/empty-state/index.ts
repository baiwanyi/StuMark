/**
 * 空态组件：展示空数据说明与可选操作按钮，供列表、首页与详情页复用。
 * 复用约定：父组件传入 title / description / actionText；点击按钮派发 action 事件。
 * 关键约束：不包含业务跳转逻辑，跳转由父页面监听 action 处理。
 */
Component({
    properties: {
        title: { type: String, value: '暂无内容' },
        description: { type: String, value: '' },
        actionText: { type: String, value: '' },
    },
    methods: {
        onAction(): void {
            this.triggerEvent('action')
        },
    },
})
