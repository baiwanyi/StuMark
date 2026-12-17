-- 业务查询/写入 RPC：为 api 服务层提供参数化数据访问，避免业务代码拼接 SQL 或依赖 SDK 查询构建器。
-- 覆盖 family（身份解析/孩子列表/添加孩子/actAs）、point（月结查询）、exchange（兑换与预支）、
-- quota（余额/批次/流水/价目）等 S1 路由所需端点。
-- 关键不变量：所有函数以 family_id + child_id 为强制参数做租户边界过滤；只返回白名单字段；
-- 幂等写以 idempotency_key 唯一键约束；非 void 返回统一 jsonb 包装，规避 falsy 标量被归一为 {}。
-- 仅授予 service_role 执行权限，anon/authenticated 无访问。

-- 按 OPENID 解析家庭成员身份：不存在返回 {found:false}，存在返回成员与可见孩子集合。
CREATE OR REPLACE FUNCTION public.cb_identity_resolve(p_openid text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_member public.members%ROWTYPE;
    v_children jsonb;
BEGIN
    SELECT * INTO v_member FROM public.members
    WHERE openid = p_openid AND status = 'active';
    IF NOT FOUND THEN
        RETURN jsonb_build_object('found', false);
    END IF;
    SELECT COALESCE(jsonb_agg(child_profile_id ORDER BY child_profile_id), '[]'::jsonb)
    INTO v_children
    FROM public.member_child_bindings
    WHERE member_id = v_member.id;
    RETURN jsonb_build_object(
        'found', true,
        'memberId', v_member.id,
        'familyId', v_member.family_id,
        'role', v_member.role,
        'tokenVersion', v_member.token_version,
        'privacyVersion', v_member.privacy_version,
        'privacyAgreedAt', v_member.privacy_agreed_at,
        'childIds', v_children
    );
END;
$function$;

-- 首次注册：事务内建家庭、owner 成员、首个孩子、账户、家庭码，返回完整身份供签发令牌。
-- p_family_code 由服务端生成后传入（高熵随机），不在此推导。
CREATE OR REPLACE FUNCTION public.cb_identity_bootstrap(
    p_openid text,
    p_unionid text,
    p_nickname text,
    p_privacy_version text,
    p_family_code text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_family_id bigint;
    v_member_id bigint;
    v_child_id bigint;
BEGIN
    IF EXISTS (SELECT 1 FROM public.members WHERE openid = p_openid) THEN
        RAISE EXCEPTION 'IDENTITY_EXISTS';
    END IF;

    INSERT INTO public.families (name, owner_member_id, privacy_version)
    VALUES (COALESCE(NULLIF(p_nickname, ''), '我的家庭'), 0, p_privacy_version)
    RETURNING id INTO v_family_id;

    INSERT INTO public.members (family_id, openid, unionid, role, nickname, login_type, privacy_version, privacy_agreed_at, last_login_at)
    VALUES (v_family_id, p_openid, NULLIF(p_unionid, ''), 'owner', COALESCE(p_nickname, ''), 'wechat', p_privacy_version, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    RETURNING id INTO v_member_id;

    UPDATE public.families SET owner_member_id = v_member_id WHERE id = v_family_id;

    INSERT INTO public.child_profiles (family_id, nickname, created_by_member_id)
    VALUES (v_family_id, COALESCE(NULLIF(p_nickname, ''), '孩子'), v_member_id)
    RETURNING id INTO v_child_id;

    INSERT INTO public.member_child_bindings (member_id, child_profile_id, relation)
    VALUES (v_member_id, v_child_id, 'guardian');

    PERFORM public.cb_credit_ensure_account(v_family_id);

    INSERT INTO public.family_codes (family_id, code) VALUES (v_family_id, p_family_code);

    INSERT INTO public.consent_records (family_id, consenter_member_id, consent_type, policy_version, action, source)
    VALUES (v_family_id, v_member_id, 'privacy_policy', p_privacy_version, 'grant', 'popup');

    INSERT INTO public.audit_logs (family_id, actor_member_id, actor_role, action, result)
    VALUES (v_family_id, v_member_id, 'owner', 'family.bootstrap', 'success');

    RETURN jsonb_build_object(
        'familyId', v_family_id,
        'memberId', v_member_id,
        'role', 'owner',
        'tokenVersion', 0,
        'childIds', jsonb_build_array(v_child_id)
    );
END;
$function$;

-- 按成员 ID 校验账户状态与令牌版本：供服务层二次校验令牌是否已吊销。
CREATE OR REPLACE FUNCTION public.cb_identity_resolve_by_id(p_member_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_status text;
    v_version bigint;
BEGIN
    SELECT status, token_version INTO v_status, v_version
    FROM public.members WHERE id = p_member_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('active', false, 'tokenVersion', 0);
    END IF;
    RETURN jsonb_build_object('active', v_status = 'active', 'tokenVersion', v_version);
END;
$function$;

-- 家长添加孩子：仅限 owner/parent 且在本人家庭内创建，返回新孩子 ID。
CREATE OR REPLACE FUNCTION public.cb_child_add(
    p_family_id bigint,
    p_member_id bigint,
    p_nickname text,
    p_grade text,
    p_child_id bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.members WHERE id = p_member_id AND family_id = p_family_id AND role IN ('owner', 'parent') AND status = 'active') THEN
        RAISE EXCEPTION 'FORBIDDEN';
    END IF;
    INSERT INTO public.child_profiles (id, family_id, nickname, grade, created_by_member_id)
    VALUES (p_child_id, p_family_id, p_nickname, COALESCE(p_grade, ''), p_member_id);
    INSERT INTO public.member_child_bindings (member_id, child_profile_id, relation)
    VALUES (p_member_id, p_child_id, 'guardian');
    RETURN jsonb_build_object('childId', p_child_id);
END;
$function$;

-- 孩子列表：按家庭与成员可见绑定过滤，只返回档案白名单字段。
CREATE OR REPLACE FUNCTION public.cb_child_list(p_family_id bigint, p_member_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_children jsonb;
BEGIN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', cp.id, 'name', cp.nickname, 'grade', cp.grade, 'status', cp.status
    ) ORDER BY cp.id), '[]'::jsonb)
    INTO v_children
    FROM public.child_profiles cp
    JOIN public.member_child_bindings mcb ON mcb.child_profile_id = cp.id
    WHERE cp.family_id = p_family_id AND mcb.member_id = p_member_id AND cp.status = 'active';
    RETURN jsonb_build_object('children', v_children);
END;
$function$;

-- 月结记录查询：按家庭+孩子+月份过滤，只返回汇总白名单字段。
CREATE OR REPLACE FUNCTION public.cb_month_summary_get(p_family_id bigint, p_child_id bigint, p_month text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_row public.month_summary%ROWTYPE;
BEGIN
    SELECT * INTO v_row FROM public.month_summary
    WHERE family_id = p_family_id AND child_id = p_child_id AND month = p_month;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('found', false);
    END IF;
    RETURN jsonb_build_object(
        'found', true,
        'month', v_row.month,
        'basePoints', v_row.base_points,
        'totalEarn', v_row.total_earn,
        'totalDeduct', v_row.total_deduct,
        'balance', v_row.balance
    );
END;
$function$;

-- 积分流水分页查询：按家庭+孩子过滤，倒序返回。
CREATE OR REPLACE FUNCTION public.cb_point_list(p_family_id bigint, p_child_id bigint, p_limit integer, p_offset integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_items jsonb;
    v_total bigint;
BEGIN
    SELECT count(*) INTO v_total FROM public.point_records
    WHERE family_id = p_family_id AND child_id = p_child_id;
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', id, 'type', type, 'amount', amount, 'reason', reason,
        'ruleName', rule_name, 'relatedId', related_id, 'relatedType', related_type, 'createdAt', created_at
    ) ORDER BY created_at DESC, id DESC), '[]'::jsonb)
    INTO v_items
    FROM (
        SELECT * FROM public.point_records
        WHERE family_id = p_family_id AND child_id = p_child_id
        ORDER BY created_at DESC, id DESC
        LIMIT p_limit OFFSET p_offset
    ) page;
    RETURN jsonb_build_object('total', v_total, 'items', v_items);
END;
$function$;

-- 兑换申请：扣积分（负向流水）+ 写兑换记录，以 requestId 派生幂等键防重复。
CREATE OR REPLACE FUNCTION public.cb_exchange_create(
    p_family_id bigint,
    p_child_id bigint,
    p_item_type text,
    p_points_cost integer,
    p_detail text,
    p_idempotency_key text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_exchange_id bigint;
    v_point_id bigint;
BEGIN
    IF EXISTS (SELECT 1 FROM public.exchanges WHERE idempotency_key = p_idempotency_key) THEN
        RETURN jsonb_build_object('replayed', true);
    END IF;
    v_point_id := public.cb_point_append(
        p_family_id, p_child_id, 'exchange', -p_points_cost, p_detail, 'exchange', NULL, p_item_type,
        p_idempotency_key || ':point'
    )::jsonb ->> 'id';
    INSERT INTO public.exchanges (family_id, child_id, item_type, points_cost, detail, idempotency_key)
    VALUES (p_family_id, p_child_id, p_item_type, p_points_cost, p_detail, p_idempotency_key)
    RETURNING id INTO v_exchange_id;
    RETURN jsonb_build_object('exchangeId', v_exchange_id, 'pointId', v_point_id, 'replayed', false);
END;
$function$;

-- 兑换撤销：仅撤销本人家庭+孩子的 active 兑换，写正向返还流水。
CREATE OR REPLACE FUNCTION public.cb_exchange_revoke(
    p_family_id bigint,
    p_child_id bigint,
    p_exchange_id bigint,
    p_idempotency_key text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_cost integer;
    v_updated integer;
BEGIN
    SELECT points_cost INTO v_cost FROM public.exchanges
    WHERE id = p_exchange_id AND family_id = p_family_id AND child_id = p_child_id AND status = 'active';
    IF NOT FOUND THEN
        RETURN jsonb_build_object('revoked', false);
    END IF;
    UPDATE public.exchanges SET status = 'revoked'
    WHERE id = p_exchange_id AND family_id = p_family_id AND child_id = p_child_id AND status = 'active';
    GET DIAGNOSTICS v_updated = ROW_COUNT;
    IF v_updated = 1 THEN
        PERFORM public.cb_point_append(
            p_family_id, p_child_id, 'exchange', v_cost, '兑换撤销返还', 'exchange', p_exchange_id, 'exchange',
            p_idempotency_key
        );
    END IF;
    RETURN jsonb_build_object('revoked', v_updated = 1);
END;
$function$;

-- 预支申请：金额与还款总额由服务层算好传入，写预支记录与正向积分流水。
CREATE OR REPLACE FUNCTION public.cb_advance_create(
    p_family_id bigint,
    p_child_id bigint,
    p_amount integer,
    p_total_repayment integer,
    p_installments integer,
    p_reason text,
    p_idempotency_key text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_advance_id bigint;
BEGIN
    IF EXISTS (SELECT 1 FROM public.point_advances WHERE idempotency_key = p_idempotency_key) THEN
        RETURN jsonb_build_object('replayed', true);
    END IF;
    -- 复用积分流水表记录预支发放；幂等键加后缀与预支记录区分
    PERFORM public.cb_point_append(
        p_family_id, p_child_id, 'advance', p_amount, p_reason, 'advance', NULL, 'advance',
        p_idempotency_key || ':point'
    );
    INSERT INTO public.point_advances (family_id, child_id, amount, total_repayment, installments, idempotency_key)
    VALUES (p_family_id, p_child_id, p_amount, p_total_repayment, p_installments, p_idempotency_key)
    RETURNING id INTO v_advance_id;
    RETURN jsonb_build_object('advanceId', v_advance_id, 'replayed', false);
END;
$function$;

-- 点数账户余额查询：不存在返回零余额快照。
CREATE OR REPLACE FUNCTION public.cb_credit_balance(p_family_id bigint)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_row public.credit_accounts%ROWTYPE;
BEGIN
    SELECT * INTO v_row FROM public.credit_accounts WHERE family_id = p_family_id;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('balance', 0, 'frozen', 0, 'version', 0);
    END IF;
    RETURN jsonb_build_object('balance', v_row.balance, 'frozen', v_row.frozen, 'version', v_row.version);
END;
$function$;

-- 点数流水分页查询：按家庭过滤，倒序返回白名单字段。
CREATE OR REPLACE FUNCTION public.cb_credit_ledger_list(p_family_id bigint, p_limit integer, p_offset integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_items jsonb;
    v_total bigint;
BEGIN
    SELECT count(*) INTO v_total FROM public.credit_ledger WHERE family_id = p_family_id;
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', id, 'direction', direction, 'amount', amount,
        'balanceAfter', balance_after, 'bizType', biz_type, 'bizId', biz_id, 'createdAt', created_at
    ) ORDER BY created_at DESC, id DESC), '[]'::jsonb)
    INTO v_items
    FROM (
        SELECT * FROM public.credit_ledger WHERE family_id = p_family_id
        ORDER BY created_at DESC, id DESC LIMIT p_limit OFFSET p_offset
    ) page;
    RETURN jsonb_build_object('total', v_total, 'items', v_items);
END;
$function$;

-- 生效价目查询：取 effective_from <= now 的最新版本。
CREATE OR REPLACE FUNCTION public.cb_credit_price_list()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_items jsonb;
BEGIN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'actionCode', action_code, 'creditCost', credit_cost, 'version', version
    ) ORDER BY action_code), '[]'::jsonb)
    INTO v_items
    FROM public.credit_price_list
    WHERE effective_from <= CURRENT_TIMESTAMP
      AND version = (SELECT max(version) FROM public.credit_price_list WHERE effective_from <= CURRENT_TIMESTAMP);
    RETURN jsonb_build_object('items', v_items);
END;
$function$;

-- 统一撤销/授权：以下全部仅 service_role 可执行，匿名与登录角色不可直接读业务表。
REVOKE ALL ON FUNCTION public.cb_identity_resolve(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cb_identity_resolve_by_id(bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cb_identity_bootstrap(text, text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cb_child_add(bigint, bigint, text, text, bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cb_child_list(bigint, bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cb_month_summary_get(bigint, bigint, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cb_point_list(bigint, bigint, integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cb_exchange_create(bigint, bigint, text, integer, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cb_exchange_revoke(bigint, bigint, bigint, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cb_advance_create(bigint, bigint, integer, integer, integer, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cb_credit_balance(bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cb_credit_ledger_list(bigint, integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cb_credit_price_list() FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.cb_identity_resolve(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.cb_identity_resolve_by_id(bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.cb_identity_bootstrap(text, text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.cb_child_add(bigint, bigint, text, text, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.cb_child_list(bigint, bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.cb_month_summary_get(bigint, bigint, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.cb_point_list(bigint, bigint, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.cb_exchange_create(bigint, bigint, text, integer, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.cb_exchange_revoke(bigint, bigint, bigint, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.cb_advance_create(bigint, bigint, integer, integer, integer, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.cb_credit_balance(bigint) TO service_role;
GRANT EXECUTE ON FUNCTION public.cb_credit_ledger_list(bigint, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.cb_credit_price_list() TO service_role;
