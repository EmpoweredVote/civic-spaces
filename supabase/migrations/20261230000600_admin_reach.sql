-- ============================================================================
-- Admin reach, logged — Phase 20-02, plan 3 task 7
-- 2026-12-30
--
-- §8.5: "An EV admin may read inside any community. Stated in the product where
-- someone accepts an invite, and on the community's governance page. Every use
-- writes an `action_log` row — which protects the admin as much as the member,
-- and is the thing that makes the reach legitimate rather than merely
-- available."
--
-- Design: docs/superpowers/specs/2026-12-29-community-consoles-and-governance-design.md §8.5, §8.1
--
-- 🔴 THIS IS THE LARGEST SINGLE CALL IN THE DOCUMENT (§11.16): four DEFINER
--    mirrors of the public RPCs, NOT a widened RLS policy and NOT a temporary
--    `slice_members` row. Both alternatives were considered and are worse:
--
--      · Widening `posts_select_slice_member` and friends with a super-admin arm
--        puts a new arm in the core read path of EVERY slice in the app,
--        including the two sibling-shard policies that join `slices` twice, four
--        weeks after a `USING (true)` on `slices` published a community's
--        existence to every signed-in account. The blast radius is the whole
--        forum; the feature is one person reading two communities.
--
--      · Writing the admin a temporary `slice_members` row is cheapest to build
--        and the worst outcome: it makes an admin indistinguishable from a
--        member in the roster, the member count and the feed — so the one reach
--        we promised to make LEGIBLE becomes the one that is invisible by
--        construction.
--
--    ⛔ Do not "simplify" this file into either of them.
--
-- 🔴 EVERY MIRROR IS VOLATILE BECAUSE EVERY MIRROR WRITES. A STABLE function
--    cannot INSERT, and the trail row is the point. check:write-access 121
--    asserts all four write one; a mirror quietly marked STABLE would be a read
--    that leaves no trace, which is anti-goal 3.
--
-- 🔴 ONE ROW PER CALL, EVERY ROW KEPT. The Council reads the trail and a gap in
--    it is what an audit cannot recover. The collapse to one entry per admin per
--    day belongs to `community_history` and is DISPLAY ONLY;
--    `admin_action_trail` below returns the rows ungrouped.
--    (The flag queue is the one exception and says why in its own file: it is
--    polled every 30 seconds, so it logs once per community per UTC day.)
--
-- 🔑 THEY RETURN THE SHAPES THE EXISTING HOOKS ALREADY MAP, so `PostCard`,
--    `ReplyCard` and `ThreadView` are reused unchanged. If that stops being true
--    while this is built, STOP AND SAY SO — the spec names it as the signal that
--    call §11.16 was wrong, and a second copy of the forum is the phase design's
--    own anti-goal.
--
-- 🔴 APPOINTMENT OF PLATFORM MODERATORS LANDS HERE, where plan 2 left it: "that
--    rule governs civic_spaces.moderators, which is the platform tier, and
--    nothing in this plan writes that table." Only a platform moderator may
--    create another (Chris's rule, 12-10 §5.8), and only a SUPER-ADMIN may set
--    the super-admin flag.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 0. The gate, written once.
--    🔑 A helper rather than five copies: five copies of an authorisation rule
--       is five places for one of them to drift. SECURITY DEFINER so it reads
--       `moderators` regardless of the caller's own policies, and revoked like
--       any other.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION civic_spaces.is_super_admin()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM civic_spaces.moderators
     WHERE user_id = (SELECT civic_spaces.current_user_id())
       AND is_super_admin
  );
$$;

CREATE OR REPLACE FUNCTION civic_spaces.log_admin_read(p_community_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO civic_spaces.action_log (moderator_id, action, target_type, target_id, community_id)
  VALUES (civic_spaces.current_user_id(), 'admin_read', 'community',
          p_community_id::text, p_community_id);
END;
$$;

-- ---------------------------------------------------------------------------
-- 1. The feed. Same columns as get_public_feed, plus the three tombstone ones.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION civic_spaces.admin_community_feed(
  p_community_id uuid,
  p_limit        integer     DEFAULT 20,
  p_cursor_at    timestamptz DEFAULT NULL,
  p_cursor_id    uuid        DEFAULT NULL
)
RETURNS TABLE (
  id                  uuid,
  slice_id            uuid,
  title               text,
  body                text,
  created_at          timestamptz,
  updated_at          timestamptz,
  reply_count         integer,
  author_display_name text,
  author_user_id      text,
  author_avatar_url   text,
  removed_by          text,
  remover_name        text,
  reason_label        text
)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_slice_id uuid;
BEGIN
  IF NOT civic_spaces.is_super_admin() THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  SELECT c.slice_id INTO v_slice_id
    FROM civic_spaces.communities c WHERE c.id = p_community_id;
  IF v_slice_id IS NULL THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  -- 🔴 BEFORE THE ROWS. A client that abandons the request mid-stream has still
  --    left the trace, and the trace is what makes the reach legitimate.
  PERFORM civic_spaces.log_admin_read(p_community_id);

  RETURN QUERY
  SELECT
    p.id, p.slice_id,
    CASE WHEN p.removed_by IS NULL THEN p.title END,
    CASE WHEN p.removed_by IS NULL THEN p.body ELSE '' END,
    p.created_at, p.updated_at, p.reply_count,
    COALESCE(cp.display_name, 'Unknown'),
    p.user_id,
    cp.avatar_url,
    p.removed_by, rp.display_name, mr.label
  FROM civic_spaces.posts p
  LEFT JOIN civic_spaces.connected_profiles cp ON cp.user_id = p.user_id
  LEFT JOIN civic_spaces.connected_profiles rp ON rp.user_id = p.removed_by
  LEFT JOIN civic_spaces.moderation_reasons mr ON mr.key     = p.reason_key
  WHERE p.slice_id = v_slice_id
    AND (p.is_deleted = false OR p.removed_by IS NOT NULL)
    AND (
      p_cursor_at IS NULL
      OR p.created_at < p_cursor_at
      OR (p.created_at = p_cursor_at AND p.id < p_cursor_id)
    )
  ORDER BY p.created_at DESC, p.id DESC
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 20), 1), 100);
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. One post.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION civic_spaces.admin_community_post(p_post_id uuid)
RETURNS TABLE (
  id                  uuid,
  slice_id            uuid,
  slice_type          text,
  geoid               text,
  title               text,
  body                text,
  created_at          timestamptz,
  updated_at          timestamptz,
  reply_count         integer,
  author_display_name text,
  author_user_id      text,
  author_avatar_url   text,
  removed_by          text,
  remover_name        text,
  reason_label        text
)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_community_id uuid;
BEGIN
  IF NOT civic_spaces.is_super_admin() THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  SELECT c.id INTO v_community_id
    FROM civic_spaces.posts p
    JOIN civic_spaces.communities c ON c.slice_id = p.slice_id
   WHERE p.id = p_post_id;

  -- 🔑 A post that is not in a community is NOT this function's business: the
  --    five public types are readable by anyone already, and a super-admin
  --    reading one needs no special reach and leaves no trail row for it.
  IF v_community_id IS NULL THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  PERFORM civic_spaces.log_admin_read(v_community_id);

  RETURN QUERY
  SELECT
    p.id, p.slice_id, s.slice_type, s.geoid,
    CASE WHEN p.removed_by IS NULL THEN p.title END,
    CASE WHEN p.removed_by IS NULL THEN p.body ELSE '' END,
    p.created_at, p.updated_at, p.reply_count,
    COALESCE(cp.display_name, 'Unknown'),
    p.user_id, cp.avatar_url,
    p.removed_by, rp.display_name, mr.label
  FROM civic_spaces.posts p
  JOIN civic_spaces.slices s ON s.id = p.slice_id
  LEFT JOIN civic_spaces.connected_profiles cp ON cp.user_id = p.user_id
  LEFT JOIN civic_spaces.connected_profiles rp ON rp.user_id = p.removed_by
  LEFT JOIN civic_spaces.moderation_reasons mr ON mr.key     = p.reason_key
  WHERE p.id = p_post_id;
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. Its replies.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION civic_spaces.admin_community_replies(
  p_post_id   uuid,
  p_limit     integer     DEFAULT 50,
  p_cursor_at timestamptz DEFAULT NULL,
  p_cursor_id uuid        DEFAULT NULL
)
RETURNS TABLE (
  id                  uuid,
  post_id             uuid,
  parent_reply_id     uuid,
  body                text,
  created_at          timestamptz,
  updated_at          timestamptz,
  author_display_name text,
  author_user_id      text,
  author_avatar_url   text
)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_community_id uuid;
BEGIN
  IF NOT civic_spaces.is_super_admin() THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  SELECT c.id INTO v_community_id
    FROM civic_spaces.posts p
    JOIN civic_spaces.communities c ON c.slice_id = p.slice_id
   WHERE p.id = p_post_id;
  IF v_community_id IS NULL THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  PERFORM civic_spaces.log_admin_read(v_community_id);

  RETURN QUERY
  SELECT
    r.id, r.post_id, r.parent_reply_id, r.body, r.created_at, r.updated_at,
    COALESCE(cp.display_name, 'Unknown'), r.user_id, cp.avatar_url
  FROM civic_spaces.replies r
  LEFT JOIN civic_spaces.connected_profiles cp ON cp.user_id = r.user_id
  WHERE r.post_id = p_post_id
    AND r.is_deleted = false
    AND (
      p_cursor_at IS NULL
      OR r.created_at > p_cursor_at
      OR (r.created_at = p_cursor_at AND r.id > p_cursor_id)
    )
  ORDER BY r.created_at ASC, r.id ASC
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 100);
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. Its roster. The same shape community_roster returns, so the same hook maps
--    it — but WITHOUT roster_visibility, which governs what MEMBERS may
--    enumerate and has nothing to say about an administrator's logged read.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION civic_spaces.admin_community_roster(
  p_community_id uuid,
  p_search       text    DEFAULT NULL,
  p_limit        integer DEFAULT 50,
  p_offset       integer DEFAULT 0
)
RETURNS TABLE (
  user_id      text,
  display_name text,
  avatar_url   text,
  tier         text,
  joined_at    timestamptz,
  is_moderator boolean,
  can_invite   boolean,
  fetched      integer
)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_slice_id uuid;
  v_limit    integer := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 100);
BEGIN
  IF NOT civic_spaces.is_super_admin() THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  SELECT c.slice_id INTO v_slice_id
    FROM civic_spaces.communities c WHERE c.id = p_community_id;
  IF v_slice_id IS NULL THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  PERFORM civic_spaces.log_admin_read(p_community_id);

  RETURN QUERY
  WITH page AS (
    SELECT sm.user_id, sm.joined_at, cp.display_name, cp.avatar_url, cp.tier
      FROM civic_spaces.slice_members sm
      LEFT JOIN civic_spaces.connected_profiles cp ON cp.user_id = sm.user_id
     WHERE sm.slice_id = v_slice_id
       AND (p_search IS NULL OR cp.display_name ILIKE '%' || p_search || '%')
     -- The `, user_id` tiebreaker is load-bearing under LIMIT/OFFSET.
     ORDER BY cp.display_name, sm.user_id
     LIMIT v_limit OFFSET GREATEST(COALESCE(p_offset, 0), 0)
  )
  SELECT
    pg.user_id, pg.display_name, pg.avatar_url, pg.tier, pg.joined_at,
    cm.user_id IS NOT NULL,
    COALESCE(cm.can_invite, false),
    (SELECT count(*)::integer FROM page)
  FROM page pg
  LEFT JOIN civic_spaces.community_moderators cm
         ON cm.community_id = p_community_id AND cm.user_id = pg.user_id
  ORDER BY pg.display_name, pg.user_id;
END;
$$;

-- ---------------------------------------------------------------------------
-- 5. The trail across all communities, UNGROUPED.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION civic_spaces.admin_action_trail(
  p_community_id uuid    DEFAULT NULL,
  p_limit        integer DEFAULT 50,
  p_offset       integer DEFAULT 0
)
RETURNS TABLE (
  entry_id       uuid,
  action         text,
  actor_name     text,
  subject_name   text,
  community_id   uuid,
  community_name text,
  reason_label   text,
  reason_note    text,
  created_at     timestamptz,
  fetched        integer
)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 100);
BEGIN
  IF NOT civic_spaces.is_super_admin() THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  -- 🔑 READING THE TRAIL IS NOT READING A COMMUNITY. It returns no post body and
  --    no member's words — only who did what, where and why — so it is the one
  --    surface here that writes no trail row of its own. A log that logged its
  --    own reads would grow without bound and bury what it was kept for.
  RETURN QUERY
  WITH page AS (
    SELECT al.* FROM civic_spaces.action_log al
     WHERE p_community_id IS NULL OR al.community_id = p_community_id
     ORDER BY al.created_at DESC, al.id DESC
     LIMIT v_limit OFFSET GREATEST(COALESCE(p_offset, 0), 0)
  )
  SELECT
    pg.id, pg.action, ap.display_name,
    -- 🔴 NAMED HERE, ALWAYS. §8.4's table: the super-admin console and
    --    action_log itself are two of the four surfaces the unnaming does NOT
    --    cover. `subject_named` governs what a COMMUNITY sees, not what an audit
    --    does.
    sp.display_name,
    pg.community_id, c.name, mr.label, pg.notes, pg.created_at,
    (SELECT count(*)::integer FROM page)
  FROM page pg
  LEFT JOIN civic_spaces.connected_profiles ap ON ap.user_id = pg.moderator_id
  LEFT JOIN civic_spaces.connected_profiles sp
         ON sp.user_id = pg.target_id AND pg.target_type = 'user'
  LEFT JOIN civic_spaces.communities c         ON c.id  = pg.community_id
  LEFT JOIN civic_spaces.moderation_reasons mr ON mr.key = pg.reason_key
  ORDER BY pg.created_at DESC, pg.id DESC;
END;
$$;

-- ---------------------------------------------------------------------------
-- 6. Platform moderators.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION civic_spaces.appoint_platform_moderator(
    p_user_id        text,
    p_is_super_admin boolean DEFAULT false
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller text := civic_spaces.current_user_id();
BEGIN
  IF NOT connect.caller_may_write() THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  -- Chris's rule, 12-10 §5.8: only a platform moderator may create another.
  IF NOT EXISTS (SELECT 1 FROM civic_spaces.moderators WHERE user_id = v_caller) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  -- 🔴 ...and only a SUPER-ADMIN may hand out the super-admin flag. A platform
  --    moderator promoting themselves into the tier that reads inside every
  --    community would make the two tiers one.
  IF p_is_super_admin AND NOT civic_spaces.is_super_admin() THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM civic_spaces.connected_profiles WHERE user_id = p_user_id) THEN
    RAISE EXCEPTION 'that member does not exist';
  END IF;

  -- ⚠ THIS GRANT CARRIES PLATFORM-WIDE SUSPEND through mod_action, not only
  --   appeals (§12.1). The console says so in its confirm step.
  --
  -- 🔴 THE FLAG IS ONLY EVER RAISED HERE, NEVER LOWERED, AND THAT `OR` IS THE
  --    WHOLE OF IT. `SET is_super_admin = EXCLUDED.is_super_admin` let ANY
  --    platform moderator "appoint" the existing super-admin with
  --    p_is_super_admin => false and silently clear the flag: the guard above
  --    only fires on the RAISING direction, so every check passed. Measured
  --    2026-12-30 against the live shape (2 moderators, 1 super-admin): it took
  --    the platform to ZERO super-admins — the state remove_platform_moderator's
  --    own guard calls unrecoverable from inside the product, because
  --    create_community, all four admin mirrors, admin_action_trail and this
  --    flag itself are gated on it. The last-super-admin guard is one function
  --    over and this path walked around it.
  --    ⛔ Demotion belongs to remove_platform_moderator, which counts first.
  INSERT INTO civic_spaces.moderators (user_id, granted_by, is_super_admin)
  VALUES (p_user_id, v_caller, p_is_super_admin)
  ON CONFLICT (user_id) DO UPDATE
    SET is_super_admin = civic_spaces.moderators.is_super_admin OR EXCLUDED.is_super_admin;
END;
$$;

CREATE OR REPLACE FUNCTION civic_spaces.remove_platform_moderator(p_user_id text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller text := civic_spaces.current_user_id();
  v_supers integer;
BEGIN
  IF NOT connect.caller_may_write() THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM civic_spaces.moderators WHERE user_id = v_caller) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  -- 🔴 THE PLATFORM MUST KEEP AT LEAST ONE SUPER-ADMIN. Nothing in this schema
  --    can repair that state from inside the product: create_community,
  --    appointment and every admin read are gated on the flag. A named error,
  --    because it is actionable.
  IF EXISTS (SELECT 1 FROM civic_spaces.moderators
              WHERE user_id = p_user_id AND is_super_admin) THEN
    SELECT count(*) INTO v_supers FROM civic_spaces.moderators WHERE is_super_admin;
    IF v_supers <= 1 THEN
      RAISE EXCEPTION 'the platform must keep at least one super-admin';
    END IF;
  END IF;

  DELETE FROM civic_spaces.moderators WHERE user_id = p_user_id;
END;
$$;

CREATE OR REPLACE FUNCTION civic_spaces.platform_moderators()
RETURNS TABLE (user_id text, display_name text, is_super_admin boolean, granted_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  -- Any platform moderator may see who the others are: the console offers
  -- Appoint and Remove, and a list nobody can read makes both of them guesses.
  IF NOT EXISTS (SELECT 1 FROM civic_spaces.moderators
                  WHERE user_id = civic_spaces.current_user_id()) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  RETURN QUERY
  SELECT m.user_id, cp.display_name, m.is_super_admin, m.granted_at
    FROM civic_spaces.moderators m
    LEFT JOIN civic_spaces.connected_profiles cp ON cp.user_id = m.user_id
   ORDER BY m.is_super_admin DESC, cp.display_name;
END;
$$;

-- ---------------------------------------------------------------------------
-- 7. Grants. C5 for all ten.
-- ---------------------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION civic_spaces.is_super_admin()                                           FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION civic_spaces.log_admin_read(uuid)                                       FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION civic_spaces.admin_community_feed(uuid, integer, timestamptz, uuid)     FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION civic_spaces.admin_community_post(uuid)                                 FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION civic_spaces.admin_community_replies(uuid, integer, timestamptz, uuid)  FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION civic_spaces.admin_community_roster(uuid, text, integer, integer)       FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION civic_spaces.admin_action_trail(uuid, integer, integer)                 FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION civic_spaces.appoint_platform_moderator(text, boolean)                  FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION civic_spaces.remove_platform_moderator(text)                            FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION civic_spaces.platform_moderators()                                      FROM PUBLIC, anon;

-- 🔴 `log_admin_read` IS AN INTERNAL HELPER AND IS GRANTED TO NOBODY. If a
--    client could call it, an admin could write a trail row for a read they did
--    not make — or, worse, the four mirrors' logging could be "replaced" by a
--    client-side call that is simply never made. It runs only from inside them.
GRANT EXECUTE ON FUNCTION civic_spaces.is_super_admin()                                          TO authenticated;
GRANT EXECUTE ON FUNCTION civic_spaces.admin_community_feed(uuid, integer, timestamptz, uuid)    TO authenticated;
GRANT EXECUTE ON FUNCTION civic_spaces.admin_community_post(uuid)                                TO authenticated;
GRANT EXECUTE ON FUNCTION civic_spaces.admin_community_replies(uuid, integer, timestamptz, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION civic_spaces.admin_community_roster(uuid, text, integer, integer)      TO authenticated;
GRANT EXECUTE ON FUNCTION civic_spaces.admin_action_trail(uuid, integer, integer)                TO authenticated;
GRANT EXECUTE ON FUNCTION civic_spaces.appoint_platform_moderator(text, boolean)                 TO authenticated;
GRANT EXECUTE ON FUNCTION civic_spaces.remove_platform_moderator(text)                           TO authenticated;
GRANT EXECUTE ON FUNCTION civic_spaces.platform_moderators()                                     TO authenticated;

DO $verify$
DECLARE
  v_sig text;
  v_vol char;
BEGIN
  FOREACH v_sig IN ARRAY ARRAY[
    'civic_spaces.is_super_admin()',
    'civic_spaces.log_admin_read(uuid)',
    'civic_spaces.admin_community_feed(uuid, integer, timestamptz, uuid)',
    'civic_spaces.admin_community_post(uuid)',
    'civic_spaces.admin_community_replies(uuid, integer, timestamptz, uuid)',
    'civic_spaces.admin_community_roster(uuid, text, integer, integer)',
    'civic_spaces.admin_action_trail(uuid, integer, integer)',
    'civic_spaces.appoint_platform_moderator(text, boolean)',
    'civic_spaces.remove_platform_moderator(text)',
    'civic_spaces.platform_moderators()'
  ] LOOP
    IF has_function_privilege('anon', v_sig, 'EXECUTE') THEN
      RAISE EXCEPTION 'anon can execute % — the REVOKE did not take', v_sig;
    END IF;
  END LOOP;

  IF has_function_privilege('authenticated', 'civic_spaces.log_admin_read(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'authenticated can call log_admin_read directly — it must be internal only';
  END IF;

  -- All four mirrors must be VOLATILE or they cannot write their own trail row.
  FOR v_sig IN SELECT unnest(ARRAY['admin_community_feed', 'admin_community_post',
                                   'admin_community_replies', 'admin_community_roster'])
  LOOP
    SELECT p.provolatile INTO v_vol FROM pg_proc p
     WHERE p.pronamespace = 'civic_spaces'::regnamespace AND p.proname = v_sig;
    IF v_vol <> 'v' THEN
      RAISE EXCEPTION '% is not VOLATILE — it cannot log the read it performs', v_sig;
    END IF;
  END LOOP;
END;
$verify$;

COMMIT;
