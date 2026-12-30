-- ============================================================================
-- Removal — Phase 20-02, plan 3 task 2
-- 2026-12-30
--
-- The first thing in Civic Spaces that can take something away from someone.
-- Plans 1 and 2 deliberately could not: "a toxic moderator cannot remove dissent,
-- because removal does not exist yet" (§9). It does now, and every line below is
-- about what has to be true before it may.
--
-- Design: docs/superpowers/specs/2026-12-29-community-consoles-and-governance-design.md §8.4
-- Depends on: 20261230000000_the_record.sql (the columns and both CHECKs).
--
-- 🔴 NEITHER OF THESE IS `mod_action`, AND NEITHER INHERITS ITS REACH (C7).
--    mod_action is owned by postgres, which holds BYPASSRLS, and its body runs
--    with every policy in this schema skipped; it also carries platform-wide
--    suspend. "Do not add a new class of caller to it." These are two narrow
--    functions that authorise on community_moderators and nothing else.
--
-- 🔴 THE REASON IS NOT OPTIONAL AND NOT FREE TEXT ALONE (§8.4). reason_key is an
--    FK into moderation_reasons and the TABLE refuses a removal without one
--    (20261230000000); p_reason_note is prose and may be empty. Each half fails
--    alone: a key-only reason resolves to the word "Other" on a surface whose
--    promise is "every removal is shown to members, with the reason", and
--    prose-only gives a Community Council a free-text column to read, which is
--    the §2.1 failure the required-reason rule exists to prevent.
--
-- 🔴 THE KEY MUST BE LIVE AND APPLICABLE. §8.7 retires a reason with
--    is_active = false and never a delete, so the RESOLVER must ignore that flag
--    (an old row keeps resolving) and the WRITER must honour it. A stale tab, a
--    replayed request and a hand-rolled PostgREST call all reach this function
--    and none of them goes near the picker. check:write-access 113.
--
-- 🔑 POST REMOVAL IS **NOT** GATED ON slice_type; MEMBER REMOVAL IS. C10's hazard
--    is the ev-accounts engine reconciling the volunteer ROSTER on every /assign,
--    deleting a membership whose role grant is absent -- so a member removal
--    against a 'volunteer'-typed slice would be silently undone AFTER the member
--    had been told it happened. It does not touch posts. Gating post removal too
--    would leave EV Volunteer Team's two moderators unable to moderate their own
--    space for a reason that does not apply to them.
--
-- ⚠ AN ALREADY-DELETED POST CANNOT BE REMOVED. If the author withdrew it, turning
--   that into a tombstone would publish "removed by <moderator>" over an act the
--   moderator did not perform. If it was already removed, the second call would
--   overwrite the first actor and reason and leave the original unrecoverable.
--   Both are refused generically.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Remove a post.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION civic_spaces.community_remove_post(
    p_post_id     uuid,
    p_reason_key  text,
    p_reason_note text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller       text := civic_spaces.current_user_id();
  v_slice_id     uuid;
  v_author_id    text;
  v_is_deleted   boolean;
  v_community_id uuid;
  v_entry_id     uuid;
BEGIN
  -- The suspension gate. THE TWELFTH PATH: SECURITY DEFINER owned by postgres,
  -- which holds BYPASSRLS, so this body runs with all thirteen RESTRICTIVE
  -- suspension policies SKIPPED. A suspended moderator removing the posts of the
  -- member who reported them is the scenario. check:write-access 111.
  IF NOT connect.caller_may_write() THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  SELECT p.slice_id, p.user_id, p.is_deleted
    INTO v_slice_id, v_author_id, v_is_deleted
    FROM civic_spaces.posts p
   WHERE p.id = p_post_id;

  -- Does not exist, or is already gone. One answer for both: a caller must not
  -- learn from an error whether a post they cannot see exists.
  IF v_slice_id IS NULL OR v_is_deleted THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  SELECT c.id INTO v_community_id
    FROM civic_spaces.communities c
   WHERE c.slice_id = v_slice_id;

  IF v_community_id IS NULL THEN
    -- A geographic slice. Platform moderation has its own function and its own
    -- reach; this one is for communities and says nothing about which it was.
    RAISE EXCEPTION 'forbidden';
  END IF;

  -- Authority: a moderator of THIS community, or any platform moderator (§8.1's
  -- ladder -- a platform moderator holds a community moderator's powers across
  -- all communities). Re-read under the caller's own identity: hiding a button
  -- is courtesy, this is the authorisation.
  IF NOT EXISTS (
        SELECT 1 FROM civic_spaces.community_moderators
         WHERE community_id = v_community_id AND user_id = v_caller
      )
     AND NOT EXISTS (SELECT 1 FROM civic_spaces.moderators WHERE user_id = v_caller)
  THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  -- 🔴 The reason, checked AFTER authority so a stranger cannot probe the
  --    vocabulary. A NAMED error, not `forbidden`: it tells the caller nothing
  --    about anyone and it is the one thing they can fix.
  IF NOT EXISTS (
    SELECT 1 FROM civic_spaces.moderation_reasons r
     WHERE r.key = p_reason_key
       AND r.is_active
       AND 'removal' = ANY (r.applies_to)
  ) THEN
    RAISE EXCEPTION 'that reason is not available';
  END IF;

  UPDATE civic_spaces.posts
     SET is_deleted = true,
         removed_by = v_caller,
         reason_key = p_reason_key
   WHERE id = p_post_id;

  -- A removed post must not also sit in the flag queue waiting to be removed.
  UPDATE civic_spaces.flags
     SET status = 'resolved'
   WHERE content_id = p_post_id::text
     AND content_type = 'post'
     AND status = 'pending';

  INSERT INTO civic_spaces.action_log (
    moderator_id, action, target_type, target_id,
    community_id, reason_key, notes
  ) VALUES (
    v_caller, 'community_remove_post', 'post', p_post_id::text,
    v_community_id, p_reason_key, p_reason_note
  )
  RETURNING id INTO v_entry_id;

  -- 🔑 reference_id IS THE ACTION, NOT THE POST. The Appeal affordance files
  --    against the action, and an upheld appeal restores the post under it -- so
  --    a notification pointing at the post would point at a row whose removal has
  --    been undone, with nothing to appeal and no record of what happened.
  INSERT INTO civic_spaces.notifications (
    recipient_id, event_type, actor_id, actor_ids, reference_id, reference_excerpt
  ) VALUES (
    v_author_id, 'moderation_removed', v_caller, ARRAY[v_caller], v_entry_id::text, NULL
  );

  RETURN v_entry_id;
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. Remove a member.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION civic_spaces.remove_community_member(
    p_community_id uuid,
    p_user_id      text,
    p_reason_key   text,
    p_reason_note  text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller     text := civic_spaces.current_user_id();
  v_slice_id   uuid;
  v_type       text;
  v_visibility text;
  v_mod_count  integer;
  v_entry_id   uuid;
BEGIN
  IF NOT connect.caller_may_write() THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  IF NOT EXISTS (
        SELECT 1 FROM civic_spaces.community_moderators
         WHERE community_id = p_community_id AND user_id = v_caller
      )
     AND NOT EXISTS (SELECT 1 FROM civic_spaces.moderators WHERE user_id = v_caller)
  THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  SELECT s.id, s.slice_type, c.roster_visibility
    INTO v_slice_id, v_type, v_visibility
    FROM civic_spaces.communities c
    JOIN civic_spaces.slices s ON s.id = c.slice_id
   WHERE c.id = p_community_id;

  IF v_slice_id IS NULL THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  -- 🔴 C10, AND IT IS A CORRECTNESS REQUIREMENT. The ev-accounts engine
  --    reconciles the volunteer roster on EVERY /assign, so this delete would be
  --    silently undone on the member's next assign -- AFTER they had been told
  --    they were removed, with a reason, in a History entry that stays. A member
  --    told they were removed, and still in the room. Same sentence as
  --    invite_to_community so a moderator reads one explanation, not two.
  IF v_type <> 'community' THEN
    RAISE EXCEPTION 'this community is still managed elsewhere';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM civic_spaces.moderation_reasons r
     WHERE r.key = p_reason_key
       AND r.is_active
       AND 'removal' = ANY (r.applies_to)
  ) THEN
    RAISE EXCEPTION 'that reason is not available';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM civic_spaces.slice_members
     WHERE slice_id = v_slice_id AND user_id = p_user_id
  ) THEN
    RAISE EXCEPTION 'that member is not in this community';
  END IF;

  -- Removing yourself is leaving, and leaving has its own door -- one that checks
  -- the last-moderator rule and writes no removal into the History.
  IF p_user_id = v_caller THEN
    RAISE EXCEPTION 'use Leave to remove yourself from a community';
  END IF;

  -- 🔴 A community must keep at least one moderator. The same clause
  --    remove_community_moderator and leave_community carry, for the same reason:
  --    a community with none can invite nobody and appoint nobody, and only a
  --    super-admin can repair it. Named, because it is actionable.
  IF EXISTS (
    SELECT 1 FROM civic_spaces.community_moderators
     WHERE community_id = p_community_id AND user_id = p_user_id
  ) THEN
    -- 🔴 LOCK BEFORE COUNTING, exactly as leave_community and
    --    remove_community_moderator do (20261229020200), and for the reason
    --    measured there: without it two concurrent removals each read count = 2,
    --    each pass this guard, each delete a DIFFERENT row — no lock conflict,
    --    no error — and the community lands on ZERO moderators. The comment
    --    below claimed to carry the siblings' clause while carrying only half
    --    of it.
    PERFORM 1 FROM civic_spaces.community_moderators
      WHERE community_id = p_community_id FOR UPDATE;

    SELECT count(*) INTO v_mod_count
      FROM civic_spaces.community_moderators
     WHERE community_id = p_community_id;
    IF v_mod_count <= 1 THEN
      RAISE EXCEPTION 'a community must keep at least one moderator';
    END IF;
  END IF;

  DELETE FROM civic_spaces.community_moderators
   WHERE community_id = p_community_id AND user_id = p_user_id;

  DELETE FROM civic_spaces.slice_members
   WHERE slice_id = v_slice_id AND user_id = p_user_id;

  -- 🔑 AND THE PROFILE SWITCH GOES WITH IT. Leaving the row behind let a removed
  --    member go on advertising a private community on their profile forever —
  --    anti-goal 1, performed by the account the community had just judged.
  --    ⚠ This is the HYGIENE half only: `leave_community` is already applied in
  --      production and still leaves its row, so the load-bearing fix is the
  --      membership term inside `profile_communities`, which fails safe for a
  --      row however it was orphaned.
  --    ⚠ to_regclass because this file is EARLIER than 20261230000700, which
  --      creates that table: between the two applies the function would
  --      otherwise raise on a table that does not exist yet.
  IF to_regclass('civic_spaces.community_member_display') IS NOT NULL THEN
    DELETE FROM civic_spaces.community_member_display
     WHERE community_id = p_community_id AND user_id = p_user_id;
  END IF;

  -- 🔴 THE NAMING DECISION IS MADE HERE, FROM THE SETTING AS IT IS NOW, AND
  --    STORED. Not read again at render. Flipping roster_visibility to 'members'
  --    later must not name everyone removed while it was 'anonymous': for a
  --    regular poster that is no new information, but for a lurker who never
  --    posted, the announcement is the only thing that ever revealed they were in
  --    the room -- and it would arrive on their way out with a reason attached.
  INSERT INTO civic_spaces.action_log (
    moderator_id, action, target_type, target_id,
    community_id, reason_key, notes, subject_named
  ) VALUES (
    v_caller, 'community_remove_member', 'user', p_user_id,
    p_community_id, p_reason_key, p_reason_note, (v_visibility = 'members')
  )
  RETURNING id INTO v_entry_id;

  -- 🔑 NAMED, TO THEM, ABOUT THEM (§8.4's surface table). The unnaming covers the
  --    member-facing History and nothing else; telling the person it happened to
  --    is not a disclosure, it is the point.
  INSERT INTO civic_spaces.notifications (
    recipient_id, event_type, actor_id, actor_ids, reference_id, reference_excerpt
  ) VALUES (
    p_user_id, 'moderation_removed', v_caller, ARRAY[v_caller], v_entry_id::text, NULL
  );

  RETURN v_entry_id;
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. Grants. 🔴 C5: a new SECURITY DEFINER is anon-callable the moment it is
--    created, because Postgres grants EXECUTE to PUBLIC by default and anon has
--    resolved this schema since Phase 18. REVOKE BEFORE GRANT, both of them.
-- ---------------------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION civic_spaces.community_remove_post(uuid, text, text) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION civic_spaces.community_remove_post(uuid, text, text) TO authenticated;

REVOKE EXECUTE ON FUNCTION civic_spaces.remove_community_member(uuid, text, text, text) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION civic_spaces.remove_community_member(uuid, text, text, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- 4. Verify. 🔴 A REVOKE THAT CANNOT REVOKE DOES NOT ERROR -- it emits a NOTICE
--    and succeeds. Read the privilege back.
-- ---------------------------------------------------------------------------
DO $verify$
DECLARE
  v_sig text;
BEGIN
  FOREACH v_sig IN ARRAY ARRAY[
    'civic_spaces.community_remove_post(uuid, text, text)',
    'civic_spaces.remove_community_member(uuid, text, text, text)'
  ] LOOP
    IF has_function_privilege('anon', v_sig, 'EXECUTE') THEN
      RAISE EXCEPTION 'anon can execute % — the REVOKE did not take', v_sig;
    END IF;
    IF NOT has_function_privilege('authenticated', v_sig, 'EXECUTE') THEN
      RAISE EXCEPTION 'authenticated cannot execute % — the GRANT did not take', v_sig;
    END IF;
  END LOOP;
END;
$verify$;

COMMIT;
