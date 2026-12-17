-- 四份协议分别同意：扩展同意类型，bootstrap 接收各协议同意标志并分别留痕。
-- 依据 docs/privacy-policy.md 与 docs/credit-terms.md：四份协议分别提供入口、分别勾选，不得合并；
-- 儿童个人信息处理规则由监护人单独同意。注册时服务端强制四份均已勾选，重复登录走解析分支不重复校验。
-- 关键不变量：consent_records 只追加 grant 留痕，不改写历史；同意类型白名单在 CHECK 与函数内双重约束；
-- 只授 service_role；不修改既有同意记录。

-- 扩展同意类型：新增消费积分规则与会员服务协议。
ALTER TABLE public.consent_records DROP CONSTRAINT IF EXISTS consent_records_consent_type_check;
ALTER TABLE public.consent_records ADD CONSTRAINT consent_records_consent_type_check
    CHECK (consent_type IN (
        'privacy_policy', 'children_rules', 'ai_processing',
        'wechat_child_login', 'credit_terms', 'membership_agreement'
    ));

-- bootstrap（四份同意版）：先移除旧签名避免 PostgREST 重载歧义。
DROP FUNCTION IF EXISTS public.cb_identity_bootstrap(text, text, text, text, text);
CREATE OR REPLACE FUNCTION public.cb_identity_bootstrap(
    p_openid text,
    p_unionid text,
    p_nickname text,
    p_privacy_version text,
    p_family_code text,
    p_consents jsonb
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE
    v_family_id bigint;
    v_member_id bigint;
    v_child_id bigint;
BEGIN
    IF EXISTS (SELECT 1 FROM public.members WHERE openid = p_openid) THEN
        RAISE EXCEPTION 'IDENTITY_EXISTS';
    END IF;
    IF p_privacy_version IS NULL OR length(p_privacy_version) = 0 THEN
        RAISE EXCEPTION 'CONSENT_REQUIRED';
    END IF;
    IF p_consents IS NULL OR jsonb_typeof(p_consents) <> 'object'
       OR COALESCE((p_consents ->> 'privacy_policy')::boolean, false) IS NOT TRUE
       OR COALESCE((p_consents ->> 'children_rules')::boolean, false) IS NOT TRUE
       OR COALESCE((p_consents ->> 'credit_terms')::boolean, false) IS NOT TRUE
       OR COALESCE((p_consents ->> 'membership_agreement')::boolean, false) IS NOT TRUE THEN
        RAISE EXCEPTION 'CONSENT_REQUIRED';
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
    VALUES
        (v_family_id, v_member_id, 'privacy_policy', p_privacy_version, 'grant', 'onboarding'),
        (v_family_id, v_member_id, 'children_rules', p_privacy_version, 'grant', 'onboarding'),
        (v_family_id, v_member_id, 'credit_terms', p_privacy_version, 'grant', 'onboarding'),
        (v_family_id, v_member_id, 'membership_agreement', p_privacy_version, 'grant', 'onboarding');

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

-- 同意管理撤回函数：移除旧签名后重建，接受新增的两种同意类型。
DROP FUNCTION IF EXISTS public.cb_privacy_consent_withdraw(bigint, bigint, varchar, varchar);
CREATE OR REPLACE FUNCTION public.cb_privacy_consent_withdraw(
    p_family_id bigint, p_member_id bigint, p_consent_type varchar, p_policy_version varchar
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.members WHERE id = p_member_id AND family_id = p_family_id) THEN
        RETURN jsonb_build_object('ok', false);
    END IF;
    IF p_consent_type NOT IN (
        'privacy_policy', 'children_rules', 'ai_processing',
        'wechat_child_login', 'credit_terms', 'membership_agreement'
    ) THEN
        RETURN jsonb_build_object('ok', false);
    END IF;
    INSERT INTO public.consent_records (
        family_id, consenter_member_id, consent_type, policy_version, scope, action, source
    ) VALUES (
        p_family_id, p_member_id, p_consent_type, p_policy_version, '', 'withdraw', 'privacy_center'
    );
    RETURN jsonb_build_object('ok', true);
END;
$function$;

-- 统一授权：仅 service_role。
DO $auth$
DECLARE fn record;
BEGIN
    FOR fn IN SELECT proname, oidvectortypes(proargtypes) AS args FROM pg_proc
              WHERE pronamespace = 'public'::regnamespace
                AND proname IN ('cb_identity_bootstrap', 'cb_privacy_consent_withdraw')
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION public.%I(%s) FROM PUBLIC, anon, authenticated', fn.proname, fn.args);
        EXECUTE format('GRANT EXECUTE ON FUNCTION public.%I(%s) TO service_role', fn.proname, fn.args);
    END LOOP;
END;
$auth$;
