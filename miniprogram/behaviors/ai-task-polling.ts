/**
 * AI 任务轮询助手：按 taskId 周期查询长任务状态，成功后回传结果、失败或超时回调。
 * 复用约定：轮询经 services/learning 的 getAiTask；页面传入 setTaskState 回调更新自身 data 中的对应状态字段。
 * 关键约束：最长轮询 150 秒、间隔 3 秒；定时器按页面实例+命名通道存于模块级映射，
 * 同一通道新轮询先清理旧定时器、不同通道互不干扰；页面 onUnload/detached 时调用 stopPolling 清理；失败只展示后端中文文案。
 */
import { getAiTask, type AiTaskState } from '../services/learning'

/** 轮询配置 */
const POLL_INTERVAL_MS = 3000
const MAX_POLL_MS = 150_000
/** 默认通道名：单 AI 任务的页面无需传通道 */
const DEFAULT_CHANNEL = 'default'

/** 轮询回调 */
interface PollingCallbacks {
    /** 更新页面轮询状态 */
    readonly setTaskState: (state: { readonly isPolling: boolean; readonly message: string }) => void
    /** 任务成功：回传结果 */
    readonly onDone: (result: unknown) => void
}

/** 页面实例到「通道名 -> 定时器 ID」的映射：不污染页面 data */
const timers = new WeakMap<object, Map<string, number>>()

/** 停止指定通道轮询并复位定时器：无通道映射时为空操作 */
function clearChannel(page: object, channel: string): void {
    const channels = timers.get(page)
    if (channels === undefined) return
    const timer = channels.get(channel)
    if (timer !== undefined) {
        clearInterval(timer)
        channels.delete(channel)
    }
}

/** 开始轮询：指定通道时先清理该通道旧定时器，其他通道不受影响 */
export function startPolling(page: object, taskId: number, callbacks: PollingCallbacks, channel = DEFAULT_CHANNEL): void {
    clearChannel(page, channel)
    const startedAt = Date.now()
    callbacks.setTaskState({ isPolling: true, message: 'AI 正在处理，请稍候…' })
    const timer = setInterval((): void => {
        void (async (): Promise<void> => {
            if (Date.now() - startedAt > MAX_POLL_MS) {
                stopPolling(page, channel)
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
                stopPolling(page, channel)
                callbacks.setTaskState({ isPolling: false, message: '' })
                callbacks.onDone(state.result)
            } else if (state.status === 'failed') {
                stopPolling(page, channel)
                callbacks.setTaskState({ isPolling: false, message: state.error || '处理失败，请重试' })
            }
        })()
    }, POLL_INTERVAL_MS)
    let channels = timers.get(page)
    if (channels === undefined) {
        channels = new Map<string, number>()
        timers.set(page, channels)
    }
    channels.set(channel, timer)
}

/** 停止轮询：不传通道时清理该页面所有通道，传通道时只清理该通道 */
export function stopPolling(page: object, channel?: string): void {
    if (channel === undefined) {
        const channels = timers.get(page)
        if (channels === undefined) return
        for (const timer of channels.values()) clearInterval(timer)
        timers.delete(page)
        return
    }
    clearChannel(page, channel)
}
