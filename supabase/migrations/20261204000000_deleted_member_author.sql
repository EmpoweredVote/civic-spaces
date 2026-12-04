-- A post or reply whose author has no profile row is shown as 'Deleted member', not 'Unknown'.
--
-- WHY: from ev-accounts CA_0464, deleting an account erases the member's
-- civic_spaces.connected_profiles row (their public name) and keeps their posts and replies.
-- So an author with no profile row is now a deleted member, and the privacy page promises
-- readers will see "Deleted member". 'Unknown' was also a name a real member could choose
-- (public names are 5–24 of A–Z, a–z, 0–9, _ and -); 'Deleted member' has a space, so it
-- cannot be one. The members' hooks use the same words (src/lib/deletedMember.ts).
--
-- OLD VALUE (each of the three bodies, one line each, otherwise unchanged):
--     COALESCE(cp.display_name, 'Unknown'),
-- NEW VALUE:
--     COALESCE(cp.display_name, 'Deleted member'),
--
-- The bodies below are the LIVE definitions (pg_get_functiondef, read on 2026-12-04), with
-- only that literal changed. They were compared with 20261030000100_public_read.sql first,
-- ignoring comments and spacing: all three were the same.
--
-- CREATE OR REPLACE on an existing function keeps its owner and its grants (anon and
-- authenticated EXECUTE from 20261030000150 / 20261030000200), so no grant is restated.
-- The post-verify asserts they survived.
--
-- After applying: run `npm run check:anon-read` (CLAUDE.md: after any migration touching
-- civic_spaces).
--
-- APPLIED to prod 2026-12-04 (ev-accounts apply-migration-file.mjs, go from Chris Andrews). Post-verify OK.
-- check:anon-read after: 46 PASS, 0 FAIL, 5 NOT RUN (no viewer test JWTs), with
-- ANON_READ_PUBLIC_PLACE=federal:US — the default place city:1805860 has no posts, which fails
-- checks 28-29 regardless of this change.

CREATE OR REPLACE FUNCTION civic_spaces.get_public_feed(p_slice_type text, p_geoid text, p_limit integer DEFAULT 20, p_cursor_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_cursor_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(id uuid, slice_id uuid, title text, body text, created_at timestamp with time zone, updated_at timestamp with time zone, reply_count integer, author_display_name text, author_user_id text, author_avatar_url text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT
    p.id,
    p.slice_id,
    p.title,
    p.body,
    p.created_at,
    p.updated_at,
    (
      SELECT count(*)::integer
      FROM civic_spaces.replies rc
      LEFT JOIN civic_spaces.connected_profiles rcp
        ON rcp.user_id = rc.user_id
      WHERE rc.post_id = p.id
        AND rc.is_deleted = false
        AND rcp.is_suspended IS NOT TRUE
        -- 🔴 The count must apply EVERY predicate get_public_replies applies, or
        -- the number and the list disagree on screen and the number is the one
        -- the reader believes. This is the same bug the visible-count fix closed
        -- for soft-deleted replies; the block filter reopens it if left out.
        AND NOT civic_spaces.public_author_is_blocked(
                  civic_spaces.current_user_id(), rc.user_id)
    ) AS reply_count,
    COALESCE(cp.display_name, 'Deleted member'),
    CASE WHEN v.visible THEN p.user_id    END,
    CASE WHEN v.visible THEN cp.avatar_url END
  FROM civic_spaces.get_public_slice(p_slice_type, p_geoid) gs
  JOIN civic_spaces.posts p
    ON p.slice_id = gs.slice_id
  LEFT JOIN civic_spaces.connected_profiles cp
    ON cp.user_id = p.user_id
  CROSS JOIN LATERAL (
    SELECT civic_spaces.public_author_is_visible(
             civic_spaces.current_user_id(), p.user_id, p.slice_id
           ) AS visible
  ) v
  WHERE p.is_deleted = false
    AND cp.is_suspended IS NOT TRUE
    -- A no-op for anon (NULL viewer). For a signed-in member it is the same
    -- bidirectional rule their own feed applies — a block that stopped at the
    -- edge of their slices was not a block.
    AND NOT civic_spaces.public_author_is_blocked(
              civic_spaces.current_user_id(), p.user_id)
    AND (
      p_cursor_at IS NULL
      OR p.created_at < p_cursor_at
      OR (p.created_at = p_cursor_at AND p.id < p_cursor_id)
    )
  ORDER BY p.created_at DESC, p.id DESC
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 20), 1), 100);
$function$;

CREATE OR REPLACE FUNCTION civic_spaces.get_public_post(p_post_id uuid)
 RETURNS TABLE(id uuid, slice_id uuid, slice_type text, geoid text, title text, body text, created_at timestamp with time zone, updated_at timestamp with time zone, reply_count integer, author_display_name text, author_user_id text, author_avatar_url text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT
    p.id,
    p.slice_id,
    s.slice_type,
    s.geoid,
    p.title,
    p.body,
    p.created_at,
    p.updated_at,
    (
      SELECT count(*)::integer
      FROM civic_spaces.replies rc
      LEFT JOIN civic_spaces.connected_profiles rcp
        ON rcp.user_id = rc.user_id
      WHERE rc.post_id = p.id
        AND rc.is_deleted = false
        AND rcp.is_suspended IS NOT TRUE
        -- Same predicate set as get_public_replies — see get_public_feed's note.
        AND NOT civic_spaces.public_author_is_blocked(
                  civic_spaces.current_user_id(), rc.user_id)
    ) AS reply_count,
    COALESCE(cp.display_name, 'Deleted member'),
    CASE WHEN v.visible THEN p.user_id     END,
    CASE WHEN v.visible THEN cp.avatar_url END
  FROM civic_spaces.posts p
  JOIN civic_spaces.slices s
    ON s.id = p.slice_id
  LEFT JOIN civic_spaces.connected_profiles cp
    ON cp.user_id = p.user_id
  CROSS JOIN LATERAL (
    SELECT civic_spaces.public_author_is_visible(
             civic_spaces.current_user_id(), p.user_id, p.slice_id
           ) AS visible
  ) v
  WHERE p.id = p_post_id
    AND s.slice_type = ANY (ARRAY['city', 'county', 'state', 'federal', 'unified']::text[])
    AND p.is_deleted = false
    AND cp.is_suspended IS NOT TRUE
    -- 🔴 A blocked author's post returns NO ROW, which makes a deep link to it
    -- resolve `unavailable` in locatePost — the same answer as deleted, private
    -- and never-existed. That conflation is the point: a member who blocked
    -- someone should not be able to tell, from a link, whether that person's
    -- post exists. get_public_replies gates through this function, so blocking
    -- the post's author closes the whole thread, not just its byline.
    AND NOT civic_spaces.public_author_is_blocked(
              civic_spaces.current_user_id(), p.user_id);
$function$;

CREATE OR REPLACE FUNCTION civic_spaces.get_public_replies(p_post_id uuid, p_limit integer DEFAULT 50, p_cursor_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_cursor_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(id uuid, post_id uuid, parent_reply_id uuid, body text, created_at timestamp with time zone, updated_at timestamp with time zone, author_display_name text, author_user_id text, author_avatar_url text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT
    r.id,
    r.post_id,
    r.parent_reply_id,
    r.body,
    r.created_at,
    r.updated_at,
    COALESCE(cp.display_name, 'Deleted member'),
    CASE WHEN v.visible THEN r.user_id     END,
    CASE WHEN v.visible THEN cp.avatar_url END
  FROM civic_spaces.get_public_post(p_post_id) gp
  JOIN civic_spaces.replies r
    ON r.post_id = gp.id
  LEFT JOIN civic_spaces.connected_profiles cp
    ON cp.user_id = r.user_id
  CROSS JOIN LATERAL (
    SELECT civic_spaces.public_author_is_visible(
             civic_spaces.current_user_id(), r.user_id, gp.slice_id
           ) AS visible
  ) v
  WHERE r.is_deleted = false
    AND cp.is_suspended IS NOT TRUE
    -- Per REPLY author, not just the post's: a blocked person replying in a
    -- thread by someone else is the common case, and the post-level gate above
    -- does not reach them.
    AND NOT civic_spaces.public_author_is_blocked(
              civic_spaces.current_user_id(), r.user_id)
    AND (
      p_cursor_at IS NULL
      OR r.created_at > p_cursor_at
      OR (r.created_at = p_cursor_at AND r.id > p_cursor_id)
    )
  ORDER BY r.created_at ASC, r.id ASC
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 100);
$function$;

DO $$
DECLARE
  f      text;
  v_src  text;
  v_slice uuid;
  v_geoid text := 'zzDmTest_' || substr(md5(random()::text || clock_timestamp()::text), 1, 8);
  v_post  uuid;
  v_name  text;
BEGIN
  -- 1. Each body carries the new label and not the old one; definer and pinned path kept.
  FOREACH f IN ARRAY ARRAY['get_public_feed', 'get_public_post', 'get_public_replies'] LOOP
    SELECT p.prosrc INTO v_src FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'civic_spaces' AND p.proname = f AND p.prosecdef
       AND p.proconfig @> ARRAY['search_path=""'];
    IF v_src IS NULL THEN RAISE EXCEPTION '%: missing, not SECURITY DEFINER, or search_path not pinned', f; END IF;
    IF position('''Deleted member''' IN v_src) = 0 OR position('''Unknown''' IN v_src) > 0 THEN
      RAISE EXCEPTION '%: label not replaced', f;
    END IF;
  END LOOP;

  -- 2. Grants survived the replace.
  IF NOT has_function_privilege('anon', 'civic_spaces.get_public_feed(text, text, integer, timestamptz, uuid)', 'EXECUTE')
     OR NOT has_function_privilege('anon', 'civic_spaces.get_public_post(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('anon', 'civic_spaces.get_public_replies(uuid, integer, timestamptz, uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'civic_spaces.get_public_feed(text, text, integer, timestamptz, uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'a public RPC lost its EXECUTE grant';
  END IF;

  -- 3. Behaviour: a post by an author with no profile row reads as 'Deleted member'.
  --    Throwaway public slice and post, removed before the end of this block.
  INSERT INTO civic_spaces.slices (slice_type, geoid, sibling_index)
  VALUES ('city', v_geoid, 1) RETURNING id INTO v_slice;
  INSERT INTO civic_spaces.posts (slice_id, user_id, body)
  VALUES (v_slice, gen_random_uuid()::text, 'zzDmTest post') RETURNING id INTO v_post;
  IF NOT EXISTS (SELECT 1 FROM civic_spaces.posts WHERE id = v_post) THEN
    RAISE EXCEPTION 'self-test fixture: post not present';
  END IF;

  SELECT author_display_name INTO v_name FROM civic_spaces.get_public_post(v_post);
  IF v_name IS DISTINCT FROM 'Deleted member' THEN
    RAISE EXCEPTION 'get_public_post: author with no profile read as % (want Deleted member)', v_name;
  END IF;
  SELECT author_display_name INTO v_name FROM civic_spaces.get_public_feed('city', v_geoid) WHERE id = v_post;
  IF v_name IS DISTINCT FROM 'Deleted member' THEN
    RAISE EXCEPTION 'get_public_feed: author with no profile read as % (want Deleted member)', v_name;
  END IF;

  DELETE FROM civic_spaces.slices WHERE id = v_slice;   -- the post cascades
  IF EXISTS (SELECT 1 FROM civic_spaces.posts WHERE id = v_post)
     OR EXISTS (SELECT 1 FROM civic_spaces.slices WHERE geoid = v_geoid) THEN
    RAISE EXCEPTION 'self-test left fixture rows behind';
  END IF;

  RAISE NOTICE 'deleted_member_author OK: three RPCs relabelled, grants kept, a profile-less author reads as Deleted member';
END $$;
