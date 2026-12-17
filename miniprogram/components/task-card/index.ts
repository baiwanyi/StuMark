/**
 * 作业卡组件：展示作业标题、学科与状态摘要，点击派发 select 事件。
 * 复用约定：父页面通过 bind:select 监听点击并跳转详情；展示字段来自列表接口。
 * 关键约束：只做展示与事件转发，不请求接口、不修改作业状态。
 */
Component({
    properties: {
        taskId: { type: String, value: '' },
        title: { type: String, value: '' },
        subject: { type: String, value: '' },
        statusText: { type: String, value: '' },
    },
    methods: {
        onSelect(): void {
            this.triggerEvent('select', { taskId: this.data.taskId })
        },
    },
})
