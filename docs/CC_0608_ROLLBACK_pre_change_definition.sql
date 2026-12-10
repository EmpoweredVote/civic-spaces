-- ROLLBACK for CC_0608 — the definition of public.admin_list_accounts that was LIVE on
-- production immediately before CC_0608 was applied on 2026-12-10, captured verbatim
-- from pg_get_functiondef. Running this restores the pre-change behaviour exactly.
--
-- Pre-change survival properties, measured at the same moment:
--   owner    = postgres
--   secdef   = true
--   settings = search_path=public
--   acl      = postgres=X/postgres | service_role=X/postgres
--
-- Reverting puts the defect back: debra@empowered.vote shows blank and
-- testing@redfox.aleeas.com shows TESTING-EMAIL, neither findable by their real handle.

CREATE OR REPLACE FUNCTION public.admin_list_accounts(p_search text DEFAULT NULL::text, p_tier text DEFAULT NULL::text, p_standing text DEFAULT NULL::text, p_page integer DEFAULT 1)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  DECLARE
    v_limit constant int := 25;
    v_offset int;
    v_total int;
    v_pages int;
    v_accounts jsonb;
  BEGIN
    v_offset := (p_page - 1) * v_limit;

    SELECT COUNT(*)::int INTO v_total
    FROM public.users u
    JOIN auth.users au ON au.id = u.id
    LEFT JOIN connect.connected_profiles cp ON cp.user_id = u.id
    LEFT JOIN empower.empowered_profiles ep ON ep.user_id = u.id AND ep.is_active = true
    WHERE u.deleted_at IS NULL
      AND (p_search IS NULL OR u.display_name ILIKE '%' || p_search || '%' OR au.email ILIKE '%' || p_search || '%')
      AND (p_standing IS NULL OR cp.account_standing = p_standing)
      AND (
        p_tier IS NULL
        OR (p_tier = 'empowered' AND ep.user_id IS NOT NULL)
        OR (p_tier = 'connected' AND cp.user_id IS NOT NULL AND ep.user_id IS NULL)
        OR (p_tier = 'inform' AND cp.user_id IS NULL)
      );

    v_pages := GREATEST(1, CEIL(v_total::float / v_limit)::int);

    SELECT jsonb_agg(row_to_json(t))
    INTO v_accounts
    FROM (
      SELECT
        u.id,
        u.display_name,
        au.email,
        u.created_at,
        cp.account_standing,
        cp.verification_status,
        CASE
          WHEN ep.user_id IS NOT NULL THEN 'empowered'
          WHEN cp.user_id IS NOT NULL THEN 'connected'
          ELSE 'inform'
        END AS tier
      FROM public.users u
      JOIN auth.users au ON au.id = u.id
      LEFT JOIN connect.connected_profiles cp ON cp.user_id = u.id
      LEFT JOIN empower.empowered_profiles ep ON ep.user_id = u.id AND ep.is_active = true
      WHERE u.deleted_at IS NULL
        AND (p_search IS NULL OR u.display_name ILIKE '%' || p_search || '%' OR au.email ILIKE '%' || p_search || '%')
        AND (p_standing IS NULL OR cp.account_standing = p_standing)
        AND (
          p_tier IS NULL
          OR (p_tier = 'empowered' AND ep.user_id IS NOT NULL)
          OR (p_tier = 'connected' AND cp.user_id IS NOT NULL AND ep.user_id IS NULL)
          OR (p_tier = 'inform' AND cp.user_id IS NULL)
        )
      ORDER BY u.created_at DESC
      LIMIT v_limit OFFSET v_offset
    ) t;

    RETURN jsonb_build_object(
      'accounts', COALESCE(v_accounts, '[]'::jsonb),
      'total', v_total,
      'page', p_page,
      'pages', v_pages
    );
  END;
  $function$;
