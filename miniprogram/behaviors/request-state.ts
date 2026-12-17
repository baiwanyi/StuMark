/**
 * 请求态行为：维护加载中与错误提示状态，供页面统一展示弱网/空数据/失败态。
 * 复用约定：请求开始调用 startRequest，成功调用 finishRequest，失败调用 failRequest。
 * 关键约束：错误提示只保存可直接展示的中文文案，不保存堆栈或上游原始错误。
 */
export const requestStateBehavior = Behavior({
    data: {
        requestState: {
            isLoading: false,
            errorMessage: '',
        },
    },
    methods: {
        /** 进入加载态并清空旧错误 */
        startRequest(): void {
            this.setData({ requestState: { isLoading: true, errorMessage: '' } })
        },
        /** 结束加载态 */
        finishRequest(): void {
            this.setData({ requestState: { isLoading: false, errorMessage: '' } })
        },
        /** 结束加载态并展示错误提示 */
        failRequest(message: string): void {
            this.setData({ requestState: { isLoading: false, errorMessage: message } })
        },
    },
})
