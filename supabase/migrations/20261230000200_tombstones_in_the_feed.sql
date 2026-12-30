-- ============================================================================
-- Tombstones reach the feed — Phase 20-02, plan 3 task 3
-- 2026-12-30
--
-- A removal is useless as accountability if it looks identical to a post that
-- was never written. §8.4: "A removed post is replaced in the feed by a visible
-- marker naming who removed it and why; its replies stay."
--
-- Design: docs/superpowers/specs/2026-12-29-community-consoles-and-governance-design.md §8.4
-- Depends on: 20261230000000_the_record.sql, 20261230000100_community_removal.sql
--
-- 🔴 MEMBERS ONLY, AND "FOR NOW" IS THE LOAD-BEARING HALF. Chris, 2026-12-29:
--    "members-only tombstones for now." The three PUBLIC RPCs -- get_public_feed,
--    get_public_post, get_public_replies -- are NOT touched here and go on
--    filtering is_deleted = false, so a removal is ABSENT to a signed-out visitor
--    rather than a marker naming a moderator and a reason.
--    This is the REVERSIBLE direction and that is why it was chosen: opening it
--    later is a change to three functions, while going the other way would mean
--    un-publishing a moderator's name from the open internet, which cannot be
--    done. check:anon-read asserts the absence so it cannot open silently.
--
-- 🔴 THE PREDICATE IS `is_deleted = false OR removed_by IS NOT NULL`, AND THE
--    SECOND TERM IS WHY THERE IS NO BACKFILL. Every post soft-deleted before
--    20261230000000 has a NULL removed_by, so it stays filtered out and renders
--    exactly as it does today. Measured on production 2026-12-30: 2 such posts,
--    0 with a remover. An author's own deletion lands in the same place, by
--    design -- src/lib/tombstone.ts has the reasoning.
--
-- 🔴 reason_label IS RESOLVED WITHOUT is_active. §8.7: retiring a reason is
--    is_active = false and never a delete, precisely so an old row keeps
--    resolving to the reason it was filed under. This is the RESOLVER. The
--    PICKER, which must honour the flag, is useModerationReasons and the two
--    removal functions.
--
-- 🔑 BOTH FUNCTIONS CHANGE TOGETHER THOUGH ONLY ONE HAS A CALLER.
--    SliceFeedPanel uses get_boosted_feed_filtered; useFeed (get_feed_filtered)
--    has no caller at all and says so in its own header. Leaving the dormant one
--    behind would make the next person to wake it up ship a feed that silently
--    drops every tombstone.
--
-- ⚠ BOTH STAY SECURITY INVOKER. RLS is what scopes them to the caller's own
--   slices, and it must keep doing so: a DEFINER here would hand every caller
--   every slice's posts.
-- ============================================================================

BEGIN;

-- A return type cannot be changed by CREATE OR REPLACE, so each is dropped and
-- recreated. Inside this transaction nothing sees the gap.
DROP FUNCTION IF EXISTS civic_spaces.get_feed_filtered(uuid, integer, timestamptz, uuid);
DROP FUNCTION IF EXISTS civic_spaces.get_boosted_feed_filtered(uuid, integer, timestamptz, uuid);

-- ---------------------------------------------------------------------------
-- 1. get_feed_filtered — dormant, kept in step.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION civic_spaces.get_feed_filtered(
  p_slice_id  uuid,
  p_limit     integer     DEFAULT 20,
  p_cursor_at timestamptz DEFAULT NULL,
  p_cursor_id uuid        DEFAULT NULL
)
RETURNS TABLE (
  id           uuid,
  slice_id     uuid,
  user_id      text,
  title        text,
  body         text,
  reply_count  integer,
  edit_history jsonb,
  is_deleted   boolean,
  removed_by   text,
  reason_key   text,
  remover_name text,
  reason_label text,
  created_at   timestamptz,
  updated_at   timestamptz
)
LANGUAGE sql STABLE SECURITY INVOKER
AS $$
  -- 🔴 A REMOVED POST'S WORDS DO NOT TRAVEL. Serving the row so it can be
  --    rendered as a tombstone must not mean serving the body it was removed FOR:
  --    a marker drawn client-side over a payload that still carries the text is a
  --    removal anyone can undo with a network tab. Blanked HERE, server-side, for
  --    the same reason the History unnaming is server-side.
  --    ⚠ KNOWN AND DELIBERATELY NOT WIDENED HERE: useThread reads `posts` through
  --      RLS with select('*'), so a member opening the thread of a removed post
  --      still receives its body -- which is exactly what it already did for every
  --      soft-deleted post before tombstones existed. Closing that is a thread RPC
  --      and a separate decision, not a quiet change inside this migration.
  SELECT p.id, p.slice_id, p.user_id,
         CASE WHEN p.removed_by IS NULL THEN p.title END,
         CASE WHEN p.removed_by IS NULL THEN p.body ELSE '' END,
         p.reply_count,
         CASE WHEN p.removed_by IS NULL THEN p.edit_history ELSE '[]'::jsonb END,
         p.is_deleted,
         p.removed_by, p.reason_key,
         rp.display_name, mr.label,
         p.created_at, p.updated_at
  FROM civic_spaces.posts p
  LEFT JOIN civic_spaces.connected_profiles rp ON rp.user_id = p.removed_by
  LEFT JOIN civic_spaces.moderation_reasons mr ON mr.key     = p.reason_key
  WHERE p.slice_id = p_slice_id
    -- 🔴 A removed post is SERVED so it can be rendered as a tombstone. A post
    --    withdrawn by its author, or removed before this migration, has a NULL
    --    removed_by and stays filtered out.
    AND (p.is_deleted = false OR p.removed_by IS NOT NULL)
    AND p.slice_id IN (
      SELECT sm.slice_id FROM civic_spaces.slice_members sm
      WHERE sm.user_id = (SELECT civic_spaces.current_user_id())
    )
    AND NOT EXISTS (
      SELECT 1 FROM civic_spaces.blocks b
      WHERE (b.blocker_id = (SELECT civic_spaces.current_user_id()) AND b.blocked_id = p.user_id)
         OR (b.blocker_id = p.user_id AND b.blocked_id = (SELECT civic_spaces.current_user_id()))
    )
    AND (p_cursor_at IS NULL OR (p.created_at, p.id) < (p_cursor_at, p_cursor_id))
  ORDER BY p.created_at DESC, p.id DESC
  LIMIT p_limit;
$$;

-- ---------------------------------------------------------------------------
-- 2. get_boosted_feed_filtered — the one SliceFeedPanel actually reads.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION civic_spaces.get_boosted_feed_filtered(
  p_slice_id  uuid,
  p_limit     integer     DEFAULT 20,
  p_cursor_at timestamptz DEFAULT NULL,
  p_cursor_id uuid        DEFAULT NULL
)
RETURNS TABLE (
  id           uuid,
  slice_id     uuid,
  author_id    text,
  title        text,
  body         text,
  is_deleted   boolean,
  removed_by   text,
  reason_key   text,
  remover_name text,
  reason_label text,
  created_at   timestamptz,
  updated_at   timestamptz,
  reply_count  integer,
  boosted_at   timestamptz
)
LANGUAGE sql STABLE SECURITY INVOKER
AS $$
  WITH
    my_id AS (
      SELECT civic_spaces.current_user_id() AS uid
    ),
    boosted_authors AS (
      SELECT CASE
        WHEN f.user_low = (SELECT uid FROM my_id) THEN f.user_high
        ELSE f.user_low
      END AS author_id
      FROM civic_spaces.friendships f
      WHERE (f.user_low = (SELECT uid FROM my_id) OR f.user_high = (SELECT uid FROM my_id))
        AND f.status = 'FRIEND'
      UNION
      SELECT fo.target_id AS author_id
      FROM civic_spaces.follows fo
      WHERE fo.follower_id = (SELECT uid FROM my_id)
    )
  SELECT
    p.id,
    p.slice_id,
    p.user_id  AS author_id,
    -- 🔑 `title` WAS NEVER RETURNED HERE, and useBoostedFeed has been writing
    --    `title: p.title ?? null` against a column that did not exist -- so every
    --    headline in every feed has rendered as null since this RPC was written.
    --    Adding it costs nothing and the hook already handles it; splitHeadline
    --    falls back to the body either way, which is why nobody saw it.
    -- See the blanking note on get_feed_filtered above: the words a post was
    -- removed for do not travel with the marker that says it was removed.
    CASE WHEN p.removed_by IS NULL THEN p.title END,
    CASE WHEN p.removed_by IS NULL THEN p.body ELSE '' END,
    p.is_deleted,
    p.removed_by,
    p.reason_key,
    rp.display_name AS remover_name,
    mr.label        AS reason_label,
    p.created_at,
    p.updated_at,
    p.reply_count,
    CASE
      WHEN ba.author_id IS NOT NULL
      THEN p.created_at + INTERVAL '2 hours'
      ELSE p.created_at
    END AS boosted_at
  FROM civic_spaces.posts p
  LEFT JOIN boosted_authors ba              ON ba.author_id = p.user_id
  LEFT JOIN civic_spaces.connected_profiles rp ON rp.user_id = p.removed_by
  LEFT JOIN civic_spaces.moderation_reasons mr ON mr.key     = p.reason_key
  WHERE p.slice_id = p_slice_id
    AND (p.is_deleted = false OR p.removed_by IS NOT NULL)
    AND NOT EXISTS (
      SELECT 1 FROM civic_spaces.blocks b
      WHERE (b.blocker_id = (SELECT uid FROM my_id) AND b.blocked_id = p.user_id)
         OR (b.blocker_id = p.user_id AND b.blocked_id = (SELECT uid FROM my_id))
    )
    AND (
      p_cursor_at IS NULL
      OR (
        CASE WHEN ba.author_id IS NOT NULL THEN p.created_at + INTERVAL '2 hours' ELSE p.created_at END,
        p.id
      ) < (p_cursor_at, p_cursor_id)
    )
  ORDER BY boosted_at DESC, p.id DESC
  LIMIT p_limit;
$$;

-- ---------------------------------------------------------------------------
-- 3. Grants. These are SECURITY INVOKER, so C5's anon hazard does not apply the
--    same way -- but `anon` holds USAGE on this schema and PUBLIC holds EXECUTE
--    by default on a freshly created function, and a DROP+CREATE resets the ACL
--    that the original CREATE never set either. Two mechanisms, as everywhere
--    else here: RLS refuses anon a row, and the revoke refuses the call.
-- ---------------------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION civic_spaces.get_feed_filtered(uuid, integer, timestamptz, uuid) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION civic_spaces.get_feed_filtered(uuid, integer, timestamptz, uuid) TO authenticated;

REVOKE EXECUTE ON FUNCTION civic_spaces.get_boosted_feed_filtered(uuid, integer, timestamptz, uuid) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION civic_spaces.get_boosted_feed_filtered(uuid, integer, timestamptz, uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- 4. Verify.
-- ---------------------------------------------------------------------------
DO $verify$
DECLARE
  v_sig    text;
  v_cols   integer;
  v_public integer;
BEGIN
  FOREACH v_sig IN ARRAY ARRAY[
    'civic_spaces.get_feed_filtered(uuid, integer, timestamptz, uuid)',
    'civic_spaces.get_boosted_feed_filtered(uuid, integer, timestamptz, uuid)'
  ] LOOP
    IF has_function_privilege('anon', v_sig, 'EXECUTE') THEN
      RAISE EXCEPTION 'anon can execute % — the REVOKE did not take', v_sig;
    END IF;
    IF NOT has_function_privilege('authenticated', v_sig, 'EXECUTE') THEN
      RAISE EXCEPTION 'authenticated cannot execute % — the GRANT did not take', v_sig;
    END IF;
  END LOOP;

  -- Both carry the four new columns.
  SELECT count(*) INTO v_cols
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'civic_spaces'
     AND p.proname IN ('get_feed_filtered', 'get_boosted_feed_filtered')
     AND 'removed_by'   = ANY (p.proargnames)
     AND 'reason_key'   = ANY (p.proargnames)
     AND 'remover_name' = ANY (p.proargnames)
     AND 'reason_label' = ANY (p.proargnames);
  IF v_cols <> 2 THEN
    RAISE EXCEPTION 'expected both feed RPCs to return the four removal columns, found %', v_cols;
  END IF;

  -- 🔴 THE THREE PUBLIC RPCs STILL FILTER is_deleted. The decision, not an
  --    accident: if this ever fails, tombstones have been opened to the open
  --    internet and a moderator's name published where it cannot be withdrawn.
  SELECT count(*) INTO v_public
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'civic_spaces'
     AND p.proname IN ('get_public_feed', 'get_public_post', 'get_public_replies')
     AND p.prosrc LIKE '%is_deleted = false%';
  IF v_public <> 3 THEN
    RAISE EXCEPTION 'a public RPC stopped filtering is_deleted (% of 3 still do) — members-only tombstones are a DECISION (§8.4)', v_public;
  END IF;
END;
$verify$;

COMMIT;
