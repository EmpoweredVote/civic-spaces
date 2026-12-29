-- ============================================================================
-- mod_action's 'suspend' suspends the member
-- 2026-12-29
--
-- WHAT IS BROKEN
--
-- The moderator Suspend button suspends nobody. mod_action's suspend branch
-- writes civic_spaces.connected_profiles, which is a display mirror. Enforcement
-- is connect.caller_may_write(), called by the thirteen RESTRICTIVE policies in
-- 20261213000000, and it reads connect.connected_profiles. No trigger carries
-- one to the other, so a member "suspended" here keeps every write path.
--
-- Latent, not live: civic_spaces.moderators holds 0 rows (measured 2026-12-29),
-- so nobody can press the button. Apply this BEFORE the first moderator is seated.
--
-- THE FIX
--
-- Call connect.suspend_member(uuid) first, then write the mirror. That function
-- is ev-accounts' (CC_0620, their #2304, live since 2026-12-16). We call a verb
-- rather than write their table for the reason 20261213000000 gives for the read
-- side: the meaning of a standing value stays with them.
--
-- It returns false when the member has no Connect profile. That RAISES here, so
-- the whole action rolls back: no action_log row, and the flag stays pending.
-- A moderation act that quietly does nothing is the defect being fixed.
--
-- Two cases that used to report success now raise:
--   * the target is NULL or not a uuid (missing content, or a synthetic persona)
--   * the target has no Connect profile
--
-- NOT CHANGED: the roster check, the moderator's own standing check, and the
-- remove, dismiss and warn branches. The verification block proves it by
-- comparing against the definition that was live before this file ran.
--
-- Full account: docs/ACCOUNTS-TEAM-NOTE-your-suspend-button-writes-the-mirror-
-- and-suspends-nobody-2026-12-16.md
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- Preflight. The verb exists, returns boolean, and mod_action's owner can call
-- it. mod_action is SECURITY DEFINER, so the owner's privilege is what matters.
-- ---------------------------------------------------------------------------
DO $mig$
DECLARE
  v_oid   oid := to_regprocedure('connect.suspend_member(uuid)');
  v_owner oid;
BEGIN
  IF v_oid IS NULL THEN
    RAISE EXCEPTION 'connect.suspend_member(uuid) does not exist. ev-accounts CC_0620 must be applied first.';
  END IF;

  IF (SELECT prorettype FROM pg_proc WHERE oid = v_oid) <> 'boolean'::regtype THEN
    RAISE EXCEPTION 'connect.suspend_member(uuid) no longer returns boolean';
  END IF;

  SELECT proowner INTO v_owner FROM pg_proc
   WHERE oid = 'civic_spaces.mod_action(text,text,text,text,text)'::regprocedure;

  IF NOT has_schema_privilege(v_owner, 'connect', 'USAGE')
     OR NOT has_function_privilege(v_owner, v_oid, 'EXECUTE') THEN
    RAISE EXCEPTION 'mod_action runs as %, which cannot execute connect.suspend_member(uuid)', v_owner::regrole;
  END IF;
END
$mig$;

CREATE TEMP TABLE _modaction_before ON COMMIT DROP AS
SELECT pg_get_functiondef(oid) AS def, proacl::text AS acl
FROM pg_proc
WHERE oid = 'civic_spaces.mod_action(text,text,text,text,text)'::regprocedure;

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
  v_target    text;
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
      v_target := COALESCE(p_user_id, v_author_id);

      IF v_target IS NULL OR NOT pg_input_is_valid(v_target, 'uuid') THEN
        RAISE EXCEPTION 'suspend: target is not an Accounts account';
      END IF;

      -- The suspension itself (20261229000000). Enforcement reads connect, not
      -- our mirror. False means nothing was suspended, so refuse to log one.
      IF NOT connect.suspend_member(v_target::uuid) THEN
        RAISE EXCEPTION 'suspend: no Connect profile, suspension not applied';
      END IF;

      -- The display mirror, second.
      UPDATE civic_spaces.connected_profiles
        SET account_standing = 'suspended'
        WHERE user_id = v_target;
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

-- CREATE OR REPLACE keeps the existing ACL. Written anyway, as 20261102000300 does.
REVOKE EXECUTE ON FUNCTION civic_spaces.mod_action(text,text,text,text,text) FROM PUBLIC, anon;

-- ---------------------------------------------------------------------------
-- Verification. Any failure rolls the whole file back.
-- ---------------------------------------------------------------------------
DO $mig$
DECLARE
  v_fn       regprocedure := 'civic_spaces.mod_action(text,text,text,text,text)'::regprocedure;
  v_old      text;
  v_old_acl  text;
  v_new      text;
  v_expected text;
BEGIN
  SELECT def, acl INTO v_old, v_old_acl FROM _modaction_before;
  v_new := pg_get_functiondef(v_fn);

  -- 1. The old definition with exactly these two replacements and nothing else.
  --    This also catches live drift: a body changed by hand would be overwritten
  --    by the CREATE above, and would not match here.
  v_expected := replace(v_old,
$old$  v_author_id text;
$old$,
$new$  v_author_id text;
  v_target    text;
$new$);
  v_expected := replace(v_expected,
$old$    WHEN 'suspend' THEN
      UPDATE civic_spaces.connected_profiles
        SET account_standing = 'suspended'
        WHERE user_id = COALESCE(p_user_id, v_author_id);
$old$,
$new$    WHEN 'suspend' THEN
      v_target := COALESCE(p_user_id, v_author_id);

      IF v_target IS NULL OR NOT pg_input_is_valid(v_target, 'uuid') THEN
        RAISE EXCEPTION 'suspend: target is not an Accounts account';
      END IF;

      -- The suspension itself (20261229000000). Enforcement reads connect, not
      -- our mirror. False means nothing was suspended, so refuse to log one.
      IF NOT connect.suspend_member(v_target::uuid) THEN
        RAISE EXCEPTION 'suspend: no Connect profile, suspension not applied';
      END IF;

      -- The display mirror, second.
      UPDATE civic_spaces.connected_profiles
        SET account_standing = 'suspended'
        WHERE user_id = v_target;
$new$);

  IF v_new IS DISTINCT FROM v_expected AND v_new IS DISTINCT FROM v_old THEN
    RAISE EXCEPTION 'mod_action is not the previous definition plus exactly the suspend change';
  END IF;

  -- 2. The change is really there (v_new = v_old is allowed above only so that
  --    a second run of this file passes).
  IF position('connect.suspend_member(v_target::uuid)' IN v_new) = 0 THEN
    RAISE EXCEPTION 'mod_action does not call connect.suspend_member';
  END IF;

  -- 3. Same security shape, same ACL, still closed to anon.
  IF NOT (SELECT prosecdef FROM pg_proc WHERE oid = v_fn) THEN
    RAISE EXCEPTION 'mod_action lost SECURITY DEFINER';
  END IF;
  IF (SELECT proacl::text FROM pg_proc WHERE oid = v_fn) IS DISTINCT FROM v_old_acl THEN
    RAISE EXCEPTION 'mod_action ACL changed';
  END IF;
  IF has_function_privilege('anon', v_fn, 'EXECUTE') THEN
    RAISE EXCEPTION 'mod_action is anon-executable';
  END IF;

  RAISE NOTICE 'OK: mod_action suspend calls connect.suspend_member; nothing else in the body or the ACL changed';
END
$mig$;

COMMIT;
