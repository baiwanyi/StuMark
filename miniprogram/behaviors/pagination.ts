/**
 * 分页行为：封装列表分页状态与加载态切换，供作业、积分等列表页复用。
 * 复用约定：页面在 data 中读取 pagination；加载完成调用 finishPagination 推进页码。
 * 关键约束：页码从 1 开始；hasMore 为 false 时页面不再触发加载。
 */

/** 分页状态快照 */
export interface PaginationState {
    readonly page: number
    readonly pageSize: number
    readonly hasMore: boolean
    readonly isLoading: boolean
}

/** 默认分页大小 */
const DEFAULT_PAGE_SIZE = 20

/** 创建初始分页状态 */
function createInitialPagination(): PaginationState {
    return { page: 1, pageSize: DEFAULT_PAGE_SIZE, hasMore: true, isLoading: false }
}

export const paginationBehavior = Behavior({
    data: {
        pagination: createInitialPagination(),
    },
    methods: {
        /** 重置到第一页 */
        resetPagination(): void {
            this.setData({ pagination: createInitialPagination() })
        },
        /** 标记正在加载 */
        setPaginationLoading(isLoading: boolean): void {
            this.setData({ 'pagination.isLoading': isLoading })
        },
        /** 记录一页加载完成并推进页码 */
        finishPagination(loadedCount: number, hasMore: boolean): void {
            const current = this.data.pagination as PaginationState
            const page = loadedCount > 0 ? current.page + 1 : current.page
            this.setData({ pagination: { page, pageSize: current.pageSize, hasMore, isLoading: false } })
        },
    },
})
