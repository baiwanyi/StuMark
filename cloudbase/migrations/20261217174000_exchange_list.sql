-- 兑换记录查询：供积分页展示当前孩子兑换记录与撤销入口。
-- 关键不变量：强制 family_id + child_id 过滤；只返回白名单字段；按创建时间倒序；
-- 仅 service_role 可执行；撤销逻辑仍由 cb_exchange_revoke 原子处理（含返还积分流水）。

CREATE OR REPLACE FUNCTION public.cb_exchange_list(
    p_family_id bigint,
    p_child_id bigint,
    p_limit integer,
    p_offset integer
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $function$
DECLARE
    v_total bigint;
    v_items jsonb;
BEGIN
    IF p_family_id IS NULL OR p_family_id <= 0 OR p_child_id IS NULL OR p_child_id <= 0 THEN
        RETURN jsonb_build_object('total', 0, 'items', '[]'::jsonb);
    END IF;

    SELECT count(*) INTO v_total
    FROM public.exchanges
    WHERE family_id = p_family_id AND child_id = p_child_id;

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', id, 'itemType', item_type, 'pointsCost', points_cost,
        'detail', detail, 'status', status, 'createdAt', created_at
    ) ORDER BY created_at DESC, id DESC), '[]'::jsonb)
    INTO v_items
    FROM (
        SELECT id, item_type, points_cost, detail, status, created_at
        FROM public.exchanges
        WHERE family_id = p_family_id AND child_id = p_child_id
        ORDER BY created_at DESC, id DESC
        LIMIT p_limit OFFSET p_offset
    ) page;

    RETURN jsonb_build_object('total', v_total, 'items', v_items);
END;
$function$;

REVOKE ALL ON FUNCTION public.cb_exchange_list(bigint, bigint, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cb_exchange_list(bigint, bigint, integer, integer) TO service_role;
