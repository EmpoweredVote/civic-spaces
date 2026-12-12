-- ============================================================================
-- Suspension gate for civic_spaces
-- 2026-12-13
--
-- 🔴 THIS MIGRATION CANNOT BE APPLIED UNTIL ev-accounts' CC_0613 IS APPLIED.
--    It calls connect.caller_may_write(), which that change creates. CC_0613 is
--    merged to their master and unapplied as of 2026-12-12. The preflight block
--    below aborts with a readable message rather than letting CREATE POLICY fail
--    with "function connect.caller_may_write() does not exist".
--
-- WHAT IS BROKEN
--
-- A suspended account can still write in civic_spaces. ev-accounts suspends by
-- setting connect.connected_profiles.account_standing = 'suspended' and 403ing
-- their own API; our posts go browser -> PostgREST -> RLS, so that 403 is never
-- in the path, and no policy in this schema has ever mentioned suspension in any
-- form. The only gate today is `profile?.is_suspended` read in two React
-- components. Found 2026-12-10, agreed with ev-accounts across notes 5-10 in
-- docs/. Nobody is suspended today (11 of 11 rows active), so it is latent.
--
-- THE SPLIT, as agreed in note 5 and amended by notes 9 and 10
--
--   theirs  connect.caller_may_write() -- a zero-argument SECURITY DEFINER
--           predicate in the connect schema, on their identity helper. Asks a
--           QUESTION; we never read account_standing ourselves, or a new standing
--           value would silently admit writes.
--   ours    this file: the policy surface, the function body, the comments.
--
-- 🔴 THE PREDICATE MUST NOT LIVE IN civic_spaces. A SECURITY DEFINER function in
--    this schema is anon-callable the moment it is created (Postgres grants
--    EXECUTE to PUBLIC by default and anon holds USAGE here since Phase 18), and
--    check:anon-read pins the anon-executable DEFINER set at exactly four RPCs.
--
-- ⚠ anon ALSO holds USAGE on the connect schema (measured 2026-12-12), so
--   CC_0613's own function arrives anon-callable unless they revoke beside its
--   CREATE. Reported to them in note 10; the preflight warns, and deliberately
--   does not abort -- their object, their revoke.
--
-- WHAT IS GATED: ELEVEN POLICIES AND ONE FUNCTION BODY
--
-- The eleven, enumerated from pg_policies rather than from a list kept by hand
-- (civic_spaces holds 15 write policies in all):
--
--   posts        posts_insert_slice_member, posts_update_own
--   replies      replies_insert_slice_member, replies_update_own
--   follows      follows_insert_empowered, follows_delete_own
--   friendships  friendships_insert_own, friendships_update_accept,
--                friendships_delete_own
--   blocks       blocks_insert_own
--   flags        flags_insert_own
--
-- DELIBERATELY NOT GATED, per note 5 and unchanged:
--   blocks_delete_own        unblocking someone is not a write a suspension
--                            should stop -- it only ever reduces your reach
--   notifications_update_own marking your own notification read
--
-- 🔴 THE TWELFTH PATH, AND NO POLICY CAN REACH IT (note 10 section 4).
--    civic_spaces.mod_action is SECURITY DEFINER, owned by postgres, which holds
--    BYPASSRLS -- and authenticated can EXECUTE it. The body therefore runs with
--    every policy in this schema skipped, including all thirteen created below.
--    Gating it requires a line INSIDE the function. Its own check,
--    civic_spaces.is_moderator(), reads a roster and never a standing, so without
--    this a suspended moderator keeps every moderator power including 'suspend'.
--    Latent today: moderators holds 0 rows and action_log holds 0 rows, so it has
--    never fired. The first moderator seated is when it would have gone live.
--
-- Two moderator POLICY paths are gated with the same answer -- a suspended
-- moderator does not keep the gavel: flags_update_moderator, and
-- action_log_insert_moderator. Asked of ev-accounts in note 10 section 4 in case
-- their admin surface already covers it; gated here because that is our answer.
-- Thirteen restrictive policies in total: the eleven plus those two.
--
-- WHY RESTRICTIVE POLICIES AND NOT `ALTER POLICY ... USING (old AND gate)`
--
-- Note 5 imagined amending each predicate. Do not. Two reasons, and the second
-- is the one that decides it:
--
--   1. ALTER POLICY ... USING replaces the whole expression, so every one of the
--      eleven would have to be RESTATED. replies_insert_slice_member alone is a
--      nested NOT EXISTS over blocks joined against posts and slice_members. A
--      transcription slip there does not fail -- it silently authorises the wrong
--      set, which is the exact failure mode this whole thread exists to catch.
--
--   2. 🔴 A permissive policy added LATER would bypass a gate written that way.
--      Permissive policies are OR-ed: `posts_insert_special` shipped next year
--      with no gate in it admits suspended accounts, and nothing goes red. A
--      RESTRICTIVE policy is AND-ed against the union of all permissive policies
--      for that command, so it cannot be routed around by adding another. The
--      gate stays correct without anyone remembering it exists.
--
-- Nothing below touches an existing policy. The verification block proves it.
--
-- 🔴 THE CEILING (ev-accounts reply 10 section 3, in their words)
--
--    Eight roles hold BYPASSRLS or SUPERUSER in this database: civic_spaces_app,
--    ev_api, ev_ci_read, postgres, service_role, supabase_admin,
--    supabase_etl_admin, supabase_read_only_user.
--
--    TWO OF THEM ARE THE APPLICATIONS' OWN DATABASE LOGINS -- civic_spaces_app
--    and ev_api. So this gate is not merely bypassed by Supabase's platform
--    roles; it is bypassed by every write either team makes server-side.
--    connect.caller_may_write() gates authenticated browser traffic and nothing
--    else, by construction.
--
--    That is not a defect and nothing here proposes changing it: ev-accounts'
--    standing mirror has to write OUR connected_profiles row precisely when the
--    member is being suspended, and it arrives on civic_spaces_app. The
--    alternative is worse. But a later reader must not infer that a suspended
--    account cannot be written FOR. It can. It cannot write for ITSELF from a
--    browser, which is the whole of what this buys.
--
--    Every policy below is `TO authenticated` for the same reason, and because
--    20261212000000 just finished making that explicit across the schema.
--
-- 🔴 THE FAILURE MODE TO UNDERSTAND BEFORE APPLYING
--
--    A RESTRICTIVE policy whose expression is NULL rejects the row. So if
--    connect.caller_may_write() ever returns NULL -- rather than true or false --
--    EVERY gated write fails for EVERY member, which is a total forum outage and
--    not a security event. The preflight calls it and aborts if it is not a
--    non-null boolean. That check is cheap and it is the difference between
--    finding this now and finding it from a support queue.
--
--    The predicate is written bare, not wrapped in coalesce(..., true): failing
--    closed on a broken gate is correct, and the preflight plus the control in
--    .planning are how we avoid ever getting there.
--
-- ORDERING
--   20261212000000 (applied 2026-12-12)  all 30 policies named `TO authenticated`
--   CC_0613        (theirs, unapplied)   creates connect.caller_may_write()
--   this file                            cannot be applied before CC_0613
--
-- AFTER APPLYING
--   npm run check:anon-read      (needs a privileged SUPABASE_DB_URL)
--   and the control described in .planning: watch an ACTIVE member's insert
--   SUCCEED first, then suspend and watch it refuse. A control that only ever
--   observes the refusal passes just as well against a broken gate.
--   ⚠ Set ANON_READ_PUBLIC_PLACE=federal:US -- the guard's default fixture place
--     holds zero posts and reports two FAILs that have nothing to do with this.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- Preflight. Abort on anything that would break us; warn on their hygiene.
-- ---------------------------------------------------------------------------
DO $mig$
DECLARE
  v_oid  oid;
  v_val  boolean;
BEGIN
  SELECT p.oid INTO v_oid
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'connect' AND p.proname = 'caller_may_write'
    AND p.pronargs = 0;

  IF v_oid IS NULL THEN
    RAISE EXCEPTION
      'connect.caller_may_write() does not exist. ev-accounts CC_0613 must be applied first; it is merged to their master and was unapplied as of 2026-12-12.';
  END IF;

  IF NOT has_function_privilege('authenticated', v_oid, 'EXECUTE') THEN
    RAISE EXCEPTION
      'authenticated cannot EXECUTE connect.caller_may_write(). Every gated write would fail for every member.';
  END IF;

  IF NOT has_schema_privilege('authenticated', 'connect', 'USAGE') THEN
    RAISE EXCEPTION
      'authenticated lacks USAGE on schema connect, so it cannot reach the predicate.';
  END IF;

  -- Does it answer at all, and does it answer a BOOLEAN? A NULL here would make
  -- every restrictive policy below reject every row.
  EXECUTE 'SELECT connect.caller_may_write()' INTO v_val;
  IF v_val IS NULL THEN
    RAISE EXCEPTION
      'connect.caller_may_write() returned NULL for this caller. A RESTRICTIVE policy treats NULL as a refusal, so applying this would take the forum read-only for everyone.';
  END IF;

  -- Their object, their revoke -- report, do not abort. anon holds USAGE on
  -- connect, so a DEFINER function there is anon-callable by default.
  IF has_function_privilege('anon', v_oid, 'EXECUTE') THEN
    RAISE WARNING
      'anon can EXECUTE connect.caller_may_write(). anon holds USAGE on schema connect, so the default PUBLIC grant is live. ev-accounts should REVOKE EXECUTE ... FROM PUBLIC, anon beside its CREATE (reported in note 10).';
  END IF;

  RAISE NOTICE 'preflight OK: connect.caller_may_write() exists, is executable by authenticated, and returned a non-null boolean';
END
$mig$;

-- ---------------------------------------------------------------------------
-- Snapshot, so the verification block can prove we changed nothing existing.
-- ---------------------------------------------------------------------------
CREATE TEMP TABLE _policy_before ON COMMIT DROP AS
SELECT policyname, tablename, cmd, permissive, roles::text AS roles, qual, with_check
FROM pg_policies
WHERE schemaname = 'civic_spaces';

CREATE TEMP TABLE _modaction_before ON COMMIT DROP AS
SELECT pg_get_functiondef('civic_spaces.mod_action(text,text,text,text,text)'::regprocedure) AS def;

-- ---------------------------------------------------------------------------
-- The gate: thirteen RESTRICTIVE policies, AND-ed against whatever permissive
-- policies exist for that command now or later. No existing policy is touched.
--
-- INSERT takes WITH CHECK only; DELETE takes USING only; UPDATE takes both --
-- USING to choose the row, WITH CHECK to validate the result.
-- ---------------------------------------------------------------------------

-- posts
CREATE POLICY posts_insert_requires_standing ON civic_spaces.posts
  AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (connect.caller_may_write());

CREATE POLICY posts_update_requires_standing ON civic_spaces.posts
  AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (connect.caller_may_write())
  WITH CHECK (connect.caller_may_write());

-- replies
CREATE POLICY replies_insert_requires_standing ON civic_spaces.replies
  AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (connect.caller_may_write());

CREATE POLICY replies_update_requires_standing ON civic_spaces.replies
  AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (connect.caller_may_write())
  WITH CHECK (connect.caller_may_write());

-- follows
CREATE POLICY follows_insert_requires_standing ON civic_spaces.follows
  AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (connect.caller_may_write());

CREATE POLICY follows_delete_requires_standing ON civic_spaces.follows
  AS RESTRICTIVE FOR DELETE TO authenticated
  USING (connect.caller_may_write());

-- friendships
CREATE POLICY friendships_insert_requires_standing ON civic_spaces.friendships
  AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (connect.caller_may_write());

CREATE POLICY friendships_update_requires_standing ON civic_spaces.friendships
  AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (connect.caller_may_write())
  WITH CHECK (connect.caller_may_write());

CREATE POLICY friendships_delete_requires_standing ON civic_spaces.friendships
  AS RESTRICTIVE FOR DELETE TO authenticated
  USING (connect.caller_may_write());

-- blocks: INSERT only. blocks_delete_own stays open on purpose -- see the header.
CREATE POLICY blocks_insert_requires_standing ON civic_spaces.blocks
  AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (connect.caller_may_write());

-- flags: filing a report, and the moderator's resolution of one.
CREATE POLICY flags_insert_requires_standing ON civic_spaces.flags
  AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (connect.caller_may_write());

CREATE POLICY flags_update_requires_standing ON civic_spaces.flags
  AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (connect.caller_may_write())
  WITH CHECK (connect.caller_may_write());

-- action_log: the moderator's own audit write.
CREATE POLICY action_log_insert_requires_standing ON civic_spaces.action_log
  AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (connect.caller_may_write());

-- ---------------------------------------------------------------------------
-- The twelfth path. mod_action runs as postgres (BYPASSRLS), so none of the
-- thirteen policies above is consulted inside it. The gate has to be a line in
-- the body, beside the roster check.
--
-- CREATE OR REPLACE on an EXISTING function preserves its ACL, so this does not
-- re-open it to anon (anon already cannot EXECUTE it; the verification block
-- re-asserts that). The body below is pg_get_functiondef output as of
-- 2026-12-12 with exactly one block inserted and nothing else altered -- the
-- verification block proves that by diffing against the snapshot.
--
-- The exception message is deliberately the SAME 'forbidden' the roster check
-- raises. A distinct message would tell a caller which of the two failed, which
-- discloses an account's standing to anyone who can reach the function.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION civic_spaces.mod_action(p_action text, p_content_id text DEFAULT NULL::text, p_content_type text DEFAULT 'post'::text, p_user_id text DEFAULT NULL::text, p_notes text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'civic_spaces'
AS $function$
DECLARE
  v_flag_ids  uuid[];
  v_mod_id    text := civic_spaces.current_user_id();
  v_author_id text;
BEGIN
  IF NOT civic_spaces.is_moderator() THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  -- Suspension gate (20261213000000). Same message as the roster check on
  -- purpose: a distinct one would disclose the caller's account standing.
  IF NOT connect.caller_may_write() THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  IF p_content_id IS NOT NULL THEN
    SELECT ARRAY_AGG(id) INTO v_flag_ids
    FROM civic_spaces.flags
    WHERE content_id = p_content_id AND status = 'pending';
  END IF;

  IF p_content_id IS NOT NULL THEN
    IF p_content_type = 'reply' THEN
      SELECT user_id INTO v_author_id FROM civic_spaces.replies WHERE id = p_content_id::uuid;
    ELSE
      SELECT user_id INTO v_author_id FROM civic_spaces.posts   WHERE id = p_content_id::uuid;
    END IF;
  END IF;

  CASE p_action
    WHEN 'remove' THEN
      IF p_content_type = 'reply' THEN
        UPDATE civic_spaces.replies SET is_deleted = true WHERE id = p_content_id::uuid;
      ELSE
        UPDATE civic_spaces.posts   SET is_deleted = true WHERE id = p_content_id::uuid;
      END IF;
      UPDATE civic_spaces.flags SET status = 'resolved'
        WHERE content_id = p_content_id AND status = 'pending';

    WHEN 'dismiss' THEN
      UPDATE civic_spaces.flags SET status = 'dismissed'
        WHERE content_id = p_content_id AND status = 'pending';

    WHEN 'warn' THEN
      PERFORM civic_spaces.send_warn_notification(v_author_id, p_content_id);
      UPDATE civic_spaces.flags SET status = 'resolved'
        WHERE content_id = p_content_id AND status = 'pending';

    WHEN 'suspend' THEN
      UPDATE civic_spaces.connected_profiles
        SET account_standing = 'suspended'
        WHERE user_id = COALESCE(p_user_id, v_author_id);
      IF p_content_id IS NOT NULL THEN
        UPDATE civic_spaces.flags SET status = 'resolved'
          WHERE content_id = p_content_id AND status = 'pending';
      END IF;
  END CASE;

  INSERT INTO civic_spaces.action_log (moderator_id, action, target_type, target_id, flag_ids, notes)
  VALUES (
    v_mod_id,
    p_action,
    CASE
      WHEN p_action = 'suspend' THEN 'user'
      WHEN p_content_type = 'reply' THEN 'reply'
      ELSE 'post'
    END,
    CASE
      WHEN p_action = 'suspend' AND p_user_id IS NOT NULL THEN p_user_id
      WHEN p_content_id IS NOT NULL THEN p_content_id
      ELSE ''
    END,
    COALESCE(v_flag_ids, '{}'),
    p_notes
  );
END;
$function$;

-- ---------------------------------------------------------------------------
-- Why these two tables carry write grants and no write policy.
-- ---------------------------------------------------------------------------
COMMENT ON TABLE civic_spaces.slices IS
  'Slices are created by the ev-accounts assignment engine on civic_spaces_app, never by a member. authenticated holds INSERT/UPDATE/DELETE here from Supabase default privileges, and the ABSENCE of any write policy is what denies them -- RLS is enabled and a command with no permissive policy is refused. Do not "complete" this table by adding a write policy: that absence is the gate, and it is why no suspension check is needed here.';

COMMENT ON TABLE civic_spaces.slice_members IS
  'Membership is written by the ev-accounts assignment engine on civic_spaces_app, never by a member. As with civic_spaces.slices, authenticated holds write grants from Supabase default privileges and is refused because no write policy exists -- see 20260917000000, where sibling-shard READ access was added deliberately without any write path. Adding a write policy here would both open membership forgery and route around the suspension gate, which has nothing to attach to while no such policy exists.';

-- ---------------------------------------------------------------------------
-- Verification. Five assertions; any one of them rolls the whole thing back.
-- ---------------------------------------------------------------------------
DO $mig$
DECLARE
  v_n        int;
  v_bad      text;
  v_old      text;
  v_new      text;
  v_expected text;
BEGIN
  -- 1. Exactly thirteen restrictive policies exist, all of them ours, all
  --    TO authenticated, and all calling the predicate.
  SELECT count(*) INTO v_n
  FROM pg_policies
  WHERE schemaname = 'civic_spaces' AND permissive = 'RESTRICTIVE';
  IF v_n <> 13 THEN
    RAISE EXCEPTION 'expected 13 restrictive policies in civic_spaces, found %', v_n;
  END IF;

  SELECT string_agg(policyname, ', ') INTO v_bad
  FROM pg_policies
  WHERE schemaname = 'civic_spaces' AND permissive = 'RESTRICTIVE'
    AND (roles::text <> '{authenticated}'
         OR coalesce(qual, with_check) NOT LIKE '%caller_may_write%');
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION 'restrictive policies not TO authenticated or not calling the predicate: %', v_bad;
  END IF;

  -- 2. No PERMISSIVE policy moved: same set, same roles, same predicates.
  --    A FULL JOIN so an added or a vanished policy is caught too.
  SELECT string_agg(coalesce(b.policyname, a.policyname), ', ') INTO v_bad
  FROM _policy_before b
  FULL JOIN (
    SELECT policyname, tablename, cmd, permissive, roles::text AS roles, qual, with_check
    FROM pg_policies
    WHERE schemaname = 'civic_spaces' AND permissive = 'PERMISSIVE'
  ) a USING (policyname)
  WHERE b.policyname IS NULL OR a.policyname IS NULL
     OR a.tablename   IS DISTINCT FROM b.tablename
     OR a.cmd         IS DISTINCT FROM b.cmd
     OR a.roles       IS DISTINCT FROM b.roles
     OR a.qual        IS DISTINCT FROM b.qual
     OR a.with_check  IS DISTINCT FROM b.with_check;
  IF v_bad IS NOT NULL THEN
    RAISE EXCEPTION 'a permissive policy changed, appeared or vanished: %', v_bad;
  END IF;

  -- 3. mod_action is the old definition plus EXACTLY the inserted gate, and it
  --    is still SECURITY DEFINER with its roster check intact.
  SELECT def INTO v_old FROM _modaction_before;
  v_new := pg_get_functiondef('civic_spaces.mod_action(text,text,text,text,text)'::regprocedure);

  v_expected := replace(
    v_old,
    E'  IF NOT civic_spaces.is_moderator() THEN\n    RAISE EXCEPTION \'forbidden\';\n  END IF;\n',
    E'  IF NOT civic_spaces.is_moderator() THEN\n    RAISE EXCEPTION \'forbidden\';\n  END IF;\n'
    || E'\n  -- Suspension gate (20261213000000). Same message as the roster check on\n'
    || E'  -- purpose: a distinct one would disclose the caller''s account standing.\n'
    || E'  IF NOT connect.caller_may_write() THEN\n    RAISE EXCEPTION \'forbidden\';\n  END IF;\n'
  );

  IF v_new IS DISTINCT FROM v_expected THEN
    RAISE EXCEPTION 'mod_action is not the previous definition plus exactly the suspension gate -- something else in the body changed';
  END IF;

  IF NOT (SELECT prosecdef FROM pg_proc
          WHERE oid = 'civic_spaces.mod_action(text,text,text,text,text)'::regprocedure) THEN
    RAISE EXCEPTION 'mod_action lost SECURITY DEFINER';
  END IF;

  -- 4. mod_action did not become anon-callable, and the four public RPCs are
  --    still the only anon-executable DEFINER functions in the schema.
  IF has_function_privilege('anon',
       'civic_spaces.mod_action(text,text,text,text,text)'::regprocedure, 'EXECUTE') THEN
    RAISE EXCEPTION 'mod_action became anon-executable';
  END IF;

  SELECT count(*) INTO v_n
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'civic_spaces' AND p.prosecdef
    AND has_function_privilege('anon', p.oid, 'EXECUTE');
  IF v_n <> 4 THEN
    RAISE EXCEPTION 'anon-executable SECURITY DEFINER functions in civic_spaces is %, expected exactly the 4 public RPCs', v_n;
  END IF;

  -- 5. The two deliberately ungated paths are still ungated, and anon still
  --    holds nothing it did not hold before.
  IF EXISTS (SELECT 1 FROM pg_policies
             WHERE schemaname = 'civic_spaces' AND permissive = 'RESTRICTIVE'
               AND ((tablename = 'blocks' AND cmd = 'DELETE')
                 OR (tablename = 'notifications'))) THEN
    RAISE EXCEPTION 'blocks DELETE or notifications was gated -- both are deliberately exempt';
  END IF;

  SELECT count(*) INTO v_n
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  CROSS JOIN LATERAL aclexplode(c.relacl) AS g
  WHERE n.nspname = 'civic_spaces' AND c.relkind = 'r'
    AND g.grantee = 'anon'::regrole;
  IF v_n <> 0 THEN
    RAISE EXCEPTION 'anon acquired % table privilege(s) in civic_spaces', v_n;
  END IF;

  RAISE NOTICE 'OK: 13 restrictive policies TO authenticated on the 11 member paths + 2 moderator paths, mod_action gated in-body with no other change, no permissive policy moved, blocks DELETE and notifications exempt, anon holds nothing';
END
$mig$;

COMMIT;
