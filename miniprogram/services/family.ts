/**
 * 家庭服务：封装 family 域的孩子添加接口，供家长中心绑定孩子页调用。
 * 复用约定：统一经 services/api 的 callApi；孩子列表由 services/admin 提供，本服务只承载写操作。
 * 关键约束：childId 由客户端生成正整数，服务端校验归属与角色；页面不直接拼 API 路径。
 */
import { callApi } from './api'

/** 添加孩子：返回新孩子档案 ID */
export function addChild(
    nickname: string,
    grade: string,
    childId: number,
): Promise<{ readonly childId: number }> {
    return callApi('family', 'child-add', { nickname, grade, childId })
}
