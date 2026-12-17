/**
 * AI 任务轮询助手：按 taskId 周期查询长任务状态，成功后回传结果、失败或超时回调。
 * 复用约定：轮询经 services/learning 的 getAiTask；页面传入 setTaskState 回调更新自身 data.taskState。
 * 关键约束：最长轮询 150 秒、间隔 3 秒；定时器按页面实例存于模块级映射，页面 onUnload/detached 时调用 stopPolling 清理；失败只展示后端中文文案。
 */
import { getAiTask, type AiTaskState } from '../services/learning'

/** 轮询配置 */
const POLL_INTERVAL_MS = 3000
const MAX_POLL_MS = 150_000

/** 页面实例到定时器 ID 的映射：不污染页面 data */
const timers = new WeakMap<object, number>()

/** 轮询回调 */
interface PollingCallbacks {
    /** 更新页面轮询状态 */
    readonly setTaskState: (state: { readonly isPolling: boolean; readonly message: string }) => void
    /** 任务成功：回传结果 */
    readonly onDone: (result: unknown) => void
}

/** 开始轮询：先清理旧定时器 */
export function startPolling(page: object, taskId: number, callbacks: PollingCallbacks): void {
    stopPolling(page)
    const startedAt = Date.now()
    callbacks.setTaskState({ isPolling: true, message: 'AI 正在处理，请稍候…' })
    const timer = setInterval((): void => {
        void (async (): Promise<void> => {
            if (Date.now() - startedAt > MAX_POLL_MS) {
                stopPolling(page)
                callbacks.setTaskState({ isPolling: false, message: '处理超时，请稍后重试' })
                return
            }
            let state: AiTaskState
            try {
                state = await getAiTask(taskId)
            } catch {
                return
            }
            if (state.status === 'succeeded') {
                stopPolling(page)
                callbacks.setTaskState({ isPolling: false, message: '' })
                callbacks.onDone(state.result)
            } else if (state.status === 'failed') {
                stopPolling(page)
                callbacks.setTaskState({ isPolling: false, message: state.error || '处理失败，请重试' })
            }
        })()
    }, POLL_INTERVAL_MS)
    timers.set(page, timer)
}

/** 停止轮询：清除定时器并复位状态 */
export function stopPolling(page: object): void {
    const timer = timers.get(page)
    if (timer !== undefined) {
        clearInterval(timer)
        timers.delete(page)
    }
}
