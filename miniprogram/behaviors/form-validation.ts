/**
 * 表单校验行为：维护字段级错误信息，供表单类页面统一展示校验提示。
 * 复用约定：页面校验失败时调用 setFieldError；提交前用 clearFormErrors 重置。
 * 关键约束：只负责错误信息的读写，不内置具体业务校验规则。
 */
export const formValidationBehavior = Behavior({
    data: {
        formErrors: {} as Record<string, string>,
    },
    methods: {
        /** 设置单个字段错误提示 */
        setFieldError(field: string, message: string): void {
            this.setData({ [`formErrors.${field}`]: message })
        },
        /** 清除单个字段错误提示 */
        clearFieldError(field: string): void {
            const current = this.data.formErrors as Record<string, string>
            if (!(field in current)) {
                return
            }
            const next: Record<string, string> = { ...current }
            delete next[field]
            this.setData({ formErrors: next })
        },
        /** 清空全部字段错误 */
        clearFormErrors(): void {
            this.setData({ formErrors: {} })
        },
    },
})
