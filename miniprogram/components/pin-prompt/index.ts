/**
 * PIN 代操作弹层：掩码输入 6 位孩子 PIN，确认派发 pin、取消派发 cancel。
 * 复用约定：父页面传入 visible/childName/busy/errorMessage 控制显示与错误，成功后由父页面关闭；
 * 本组件只收集 PIN 并校验格式，服务端校验与票据签发由父页面经 services/child-scope 完成。
 * 关键约束：PIN 用 password 掩码输入、不持久化、不入日志；格式非 6 位数字不派发确认；
 * 错误由父页面回传 errorMessage 在本弹层内展示以支持同弹层重试。
 */
Component({
    properties: {
        visible: { type: Boolean, value: false },
        childName: { type: String, value: '' },
        busy: { type: Boolean, value: false },
        errorMessage: { type: String, value: '' },
    },
    data: {
        pin: '',
    },
    observers: {
        visible(visible: boolean): void {
            if (!visible) this.setData({ pin: '' })
        },
    },
    methods: {
        onPinInput(event: { readonly detail: { readonly value: string } }): void {
            this.setData({ pin: event.detail.value })
        },
        onConfirm(): void {
            if (this.data.busy) return
            const pin = this.data.pin.trim()
            if (!/^\d{6}$/.test(pin)) {
                this.triggerEvent('invalidpin')
                return
            }
            this.triggerEvent('confirm', { pin })
        },
        onCancel(): void {
            if (this.data.busy) return
            this.triggerEvent('cancel')
        },
        onMaskTap(): void {
            this.onCancel()
        },
    },
})
