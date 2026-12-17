/**
 * 孩子切换器组件：展示可选择的孩子列表，切换时派发 change 事件。
 * 复用约定：父组件传入 children（{ id, name }[]）与 currentId；点击后由父页面更新会话。
 * 关键约束：只派发事件，不直接读写 store；currentId 不匹配时不高亮任何项。
 */
interface ChildSwitcherTapEvent {
    readonly currentTarget: {
        readonly dataset: {
            readonly childId?: string
        }
    }
}

Component({
    properties: {
        children: { type: Array, value: [] },
        currentId: { type: String, value: '' },
    },
    methods: {
        onSelect(event: ChildSwitcherTapEvent): void {
            const childId = event.currentTarget.dataset.childId
            if (typeof childId !== 'string' || childId.length === 0 || childId === this.data.currentId) {
                return
            }
            this.triggerEvent('change', { childId })
        },
    },
})
