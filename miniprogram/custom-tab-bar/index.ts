/**
 * 自定义 tabBar：纯文字三 Tab（首页/作业/我的），选中态由页面通过 syncTabBar 同步。
 * 复用约定：tab 列表与 app.json tabBar.list 保持一致；切换使用 wx.switchTab。
 * 关键约束：不引用图片资源与 TDesign 组件，减少主包体积；仅允许 tab 页使用。
 */
interface TabItem {
    readonly pagePath: string
    readonly text: string
}

interface TabTapEvent {
    readonly currentTarget: {
        readonly dataset: {
            readonly index?: number
            readonly path?: string
        }
    }
}

Component({
    data: {
        selected: 0,
        list: [
            { pagePath: '/pages/home/index', text: '首页' },
            { pagePath: '/pages/task/list/index', text: '作业' },
            { pagePath: '/pages/mine/index', text: '我的' },
        ] as readonly TabItem[],
    },
    methods: {
        onTabTap(event: TabTapEvent): void {
            const path = event.currentTarget.dataset.path
            const index = event.currentTarget.dataset.index
            if (typeof path !== 'string' || path.length === 0 || typeof index !== 'number' || index === this.data.selected) {
                return
            }
            wx.switchTab({ url: path })
        },
    },
})
