/**
 * 孩子范围工具：读取当前成员可见孩子，并把家长选中的孩子统一记录在会话中供各读查询透传。
 * 复用约定：孩子列表复用 services/family 的 listVisibleChildren，选中态复用 store/session 的 currentChildId。
 * 关键约束：仅 active 孩子可选；会话中选中值无效时收敛到第一个 active 孩子，越界选择被忽略；
 * 孩子角色只有自身可见，传 childId 仍受服务端可见集合校验。
 */
import { issueActAs, listVisibleChildren, revokeActAs, type VisibleChild } from './family'
import { getSession, setSession } from '../store/session'

/** 孩子切换器选项 */
export interface ChildOption {
    readonly id: number
    readonly name: string
}

/** 把可见孩子收敛为切换器选项，仅保留 active */
export function buildChildOptions(children: readonly VisibleChild[]): ChildOption[] {
    return children
        .filter((child): boolean => child.status === 'active')
        .map((child): ChildOption => ({ id: child.id, name: child.name }))
}

/** 读取会话中当前选中的孩子 ID，无有效选中时返回 undefined（由服务端回落当前生效孩子） */
export function getSelectedChildId(): number | undefined {
    const raw = getSession().currentChildId
    if (raw === null) return undefined
    const id = Number(raw)
    return Number.isSafeInteger(id) && id > 0 ? id : undefined
}

/** 选中一个孩子：仅当其在可选项内时写入会话 */
export function selectChild(childId: number, options: readonly ChildOption[]): void {
    if (!options.some((option): boolean => option.id === childId)) return
    setSession({ currentChildId: String(childId) })
}

/** 加载可见孩子并保证会话中有合法选中，返回切换器选项 */
export async function ensureSelectedChild(): Promise<ChildOption[]> {
    const result = await listVisibleChildren()
    const options = buildChildOptions(result.children)
    const first = options[0]
    if (first !== undefined && getSelectedChildId() === undefined) {
        setSession({ currentChildId: String(first.id) })
    }
    return options
}

/** 家长是否为代操作模式：家长角色且持有有效票据 */
export function isActingAs(): boolean {
    return getSession().actAsTicket !== null && getSession().role !== 'child'
}

/** 校验 PIN 并换取代操作票据：成功后选中该孩子并把票据写入内存会话 */
export async function activateActAs(childId: number, pin: string, options: readonly ChildOption[]): Promise<void> {
    const result = await issueActAs(childId, pin)
    selectChild(result.childId, options)
    setSession({ actAsTicket: result.ticket, currentChildId: String(result.childId) })
}

/** 撤销当前代操作票据：切回家长本人视角 */
export async function deactivateActAs(): Promise<void> {
    const ticket = getSession().actAsTicket
    if (ticket !== null) {
        try {
            await revokeActAs(ticket)
        } catch {
            // 撤销失败不阻断本地切回
        }
    }
    setSession({ actAsTicket: null })
}

/** 读取并清除票据过期标记：返回 true 表示需引导重新验证 PIN */
export function consumeActAsExpired(): boolean {
    const expired = getSession().actAsExpired
    if (expired) setSession({ actAsExpired: false })
    return expired
}
