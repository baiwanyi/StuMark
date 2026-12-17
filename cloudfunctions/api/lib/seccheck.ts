/**
 * 内容安全校验：对作业提交文本做确定性预检，命中违规规则时拒绝且不进入扣点与评分链路。
 * 复用约定：仅使用本仓 lib/errors 的 ApiError(CONTENT_REJECTED)，不引入外部服务或密钥；
 * 违规词与规则以模块常量声明，所有判断为可复现的纯函数，便于单测。
 * 关键约束：不记录也不回显被拦截的原文；空白、占位字符与超长文本按不可评分内容处理；
 * 本模块不访问数据库、不读取配置，调用方在预扣点数之前执行。
 */
import { ApiError } from './errors'

/** 违规词片段：命中任一即判定为不可提交内容 */
const BLOCKED_FRAGMENTS: readonly string[] = [
    '赌博', '博彩', '色情', '暴力', '毒品', '诈骗', '代孕', '枪支',
]

/** 内容安全校验结果 */
export interface SecCheckResult {
    readonly passed: boolean
    readonly reason: string
}

/** 归一化文本：去除首尾空白与零宽字符，供规则判断 */
function normalizeText(content: string): string {
    return content.replace(/[\u200B-\u200D\uFEFF]/gu, '').trim()
}

/** 确定性内容安全校验：空白/占位/违规词/超长拒绝，其余放行 */
export function checkTextSecurity(content: string): SecCheckResult {
    const text = normalizeText(content)
    if (text.length < 2) {
        return { passed: false, reason: '内容过短，请填写有效的作业内容' }
    }
    if (text.length > 4000) {
        return { passed: false, reason: '内容过长，请精简后提交' }
    }
    if (new Set(text).size === 1) {
        return { passed: false, reason: '内容由重复字符组成，请重新填写' }
    }
    for (const fragment of BLOCKED_FRAGMENTS) {
        if (text.includes(fragment)) {
            return { passed: false, reason: '内容包含不适宜提交的信息，请修改后重试' }
        }
    }
    return { passed: true, reason: '' }
}

/** 断言文本可安全提交，否则抛 CONTENT_REJECTED */
export function assertTextSafe(content: string): void {
    const result = checkTextSecurity(content)
    if (!result.passed) {
        throw new ApiError('CONTENT_REJECTED', result.reason)
    }
}
