-- ============================================================================
-- Deciding an appeal — Phase 20-02, plan 3 task 6
-- 2026-12-30
--
-- ✅ Chris, 2026-12-29: "upholding an appeal reinstates, restores the post, and
--    overrules the moderator." So an appeal is a REAL REMEDY, not a record of
--    having looked. Goal 3 depends on this file.
--
-- Design: docs/superpowers/specs/2026-12-29-community-consoles-and-governance-design.md §8.4
-- Depends on: 20261230000400_appeals.sql
--
-- 🔴 THE ONE DELIBERATE CROSSING IN THIS DESIGN. uphold_appeal is a PLATFORM
--    moderator writing into a community they do not moderate. Its authorisation
--    branch is therefore the one place community scope is crossed on purpose,
--    and §10 names it: "Test that branch directly, in both directions — a
--    community moderator attempting it must be refused — and never through the
--    UI that hides the button."
--
-- 🔴 NO `community_moderators` CLAUSE, IN EITHER DIRECTION. As an OR it would let
--    the very moderator being appealed against decide the appeal; being able to
--    review your own removal is not review. As an AND it would let nobody decide
--    one, because a platform moderator is exactly the person who does NOT
--    moderate the community in question. check:write-access 120 asserts the
--    absence as hard as the presence.
--
-- 🔴 THE TRANSITION IS ONE STATEMENT, with `status = 'pending'` in the UPDATE's
--    own WHERE clause. Two concurrent upholds both pass a prior SELECT and only
--    one can win an UPDATE — the precedent accept_community_invite set in plan 2.
--
-- 🔴 BOTH SIDES ARE NOTIFIED, AND NEITHER IS OPTIONAL. §8.4: "the community
--    moderator learns they were overruled, and why — being reversed without
--    being told is the thing that makes a moderator stop trusting the system
--    they are volunteering inside."
--
-- ⛔ MODERATORSHIP IS NOT RESTORED. A removal took a membership; restoring a role
--    nobody appealed is a decision for the community, not for this function.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Uphold: reverse the removal.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION civic_spaces.uphold_appeal(
    p_appeal_id   uuid,
    p_reason_note text DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller     text := civic_spaces.current_user_id();
  v_action_id  uuid;
  v_appellant  text;
  v_action     text;
  v_target     text;
  v_community  uuid;
  v_reason_key text;
  v_mover      text;
  v_slice_id   uuid;
  v_entry_id   uuid;
BEGIN
  IF NOT connect.caller_may_write() THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  -- 🔴 THE PLATFORM TIER AND NOTHING ELSE. See the header.
  IF NOT EXISTS (SELECT 1 FROM civic_spaces.moderators WHERE user_id = v_caller) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  -- One statement, and `status = 'pending'` is IN IT.
  UPDATE civic_spaces.appeals
     SET status = 'upheld',
         decided_by = v_caller,
         decided_at = now(),
         decision_note = p_reason_note
   WHERE id = p_appeal_id
     AND status = 'pending'
  RETURNING action_log_id, appellant_id INTO v_action_id, v_appellant;

  IF v_action_id IS NULL THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  SELECT al.action, al.target_id, al.community_id, al.reason_key, al.moderator_id
    INTO v_action, v_target, v_community, v_reason_key, v_mover
    FROM civic_spaces.action_log al
   WHERE al.id = v_action_id;

  IF v_action = 'community_remove_post' THEN
    -- The post comes back exactly as it was: the bit cleared, the actor and the
    -- reason cleared with it, so no tombstone is left standing over live words.
    UPDATE civic_spaces.posts
       SET is_deleted = false,
           removed_by = NULL,
           reason_key = NULL
     WHERE id = v_target::uuid;

  ELSIF v_action = 'community_remove_member' THEN
    SELECT c.slice_id INTO v_slice_id
      FROM civic_spaces.communities c WHERE c.id = v_community;

    -- ON CONFLICT DO NOTHING: a member who rejoined in the meantime is already
    -- back, and re-inserting is the only failure mode a reinstatement has.
    INSERT INTO civic_spaces.slice_members (slice_id, user_id)
    VALUES (v_slice_id, v_appellant)
    ON CONFLICT DO NOTHING;
  END IF;

  -- 🔴 THE REVERSAL IS ITSELF A TRAIL ROW, AND IT IS NAMED. §2's fourth
  --    consequence pointed upward: EV overruling a moderator is the
  --    highest-power act in this design and is therefore the most visible.
  --    It carries the ORIGINAL reason_key so the History sentence can say what
  --    the removal had been filed under.
  -- 🔴 `reverses_entry_id` IS WHAT STOPS THE HISTORY NAMING THE WRONG PERSON.
  --    moderator_id on THIS row is the EV moderator who decided the appeal; the
  --    community moderator who made the removal is only reachable through the
  --    action being reversed. A sentence built from moderator_id alone told the
  --    community, by name, that the EV moderator performed the removal he had
  --    just reversed.
  INSERT INTO civic_spaces.action_log (
    moderator_id, action, target_type, target_id, community_id, reason_key, notes,
    reverses_entry_id
  ) VALUES (
    v_caller, 'appeal_upheld',
    CASE WHEN v_action = 'community_remove_post' THEN 'post' ELSE 'user' END,
    v_target, v_community, v_reason_key, p_reason_note,
    v_action_id
  )
  RETURNING id INTO v_entry_id;

  -- The appellant learns they are back.
  INSERT INTO civic_spaces.notifications (
    recipient_id, event_type, actor_id, actor_ids, reference_id
  ) VALUES (v_appellant, 'appeal_decided', v_caller, ARRAY[v_caller], v_action_id::text);

  -- And the moderator learns they were overruled, and why.
  INSERT INTO civic_spaces.notifications (
    recipient_id, event_type, actor_id, actor_ids, reference_id
  ) VALUES (v_mover, 'moderation_reversed', v_caller, ARRAY[v_caller], v_action_id::text);
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. Reject: the removal stands.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION civic_spaces.reject_appeal(
    p_appeal_id   uuid,
    p_reason_note text DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller     text := civic_spaces.current_user_id();
  v_action_id  uuid;
  v_appellant  text;
  v_community  uuid;
  v_reason_key text;
  v_target     text;
  v_action     text;
BEGIN
  IF NOT connect.caller_may_write() THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM civic_spaces.moderators WHERE user_id = v_caller) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  UPDATE civic_spaces.appeals
     SET status = 'rejected',
         decided_by = v_caller,
         decided_at = now(),
         decision_note = p_reason_note
   WHERE id = p_appeal_id
     AND status = 'pending'
  RETURNING action_log_id, appellant_id INTO v_action_id, v_appellant;

  IF v_action_id IS NULL THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  SELECT al.community_id, al.reason_key, al.target_id, al.action
    INTO v_community, v_reason_key, v_target, v_action
    FROM civic_spaces.action_log al WHERE al.id = v_action_id;

  -- 🔑 A REJECTION IS LOGGED TOO. "More power means more scrutiny, at every
  --    level": a community whose moderator was upheld by EV should be able to
  --    see that EV looked, not only that nothing changed. The moderator is NOT
  --    notified — nothing happened to them.
  INSERT INTO civic_spaces.action_log (
    moderator_id, action, target_type, target_id, community_id, reason_key, notes,
    reverses_entry_id
  ) VALUES (
    v_caller, 'appeal_rejected',
    CASE WHEN v_action = 'community_remove_post' THEN 'post' ELSE 'user' END,
    v_target, v_community, v_reason_key, p_reason_note,
    v_action_id
  );

  INSERT INTO civic_spaces.notifications (
    recipient_id, event_type, actor_id, actor_ids, reference_id
  ) VALUES (v_appellant, 'appeal_decided', v_caller, ARRAY[v_caller], v_action_id::text);
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. Grants and readback.
-- ---------------------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION civic_spaces.uphold_appeal(uuid, text) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION civic_spaces.uphold_appeal(uuid, text) TO authenticated;

REVOKE EXECUTE ON FUNCTION civic_spaces.reject_appeal(uuid, text) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION civic_spaces.reject_appeal(uuid, text) TO authenticated;

DO $verify$
DECLARE
  v_sig text;
BEGIN
  FOREACH v_sig IN ARRAY ARRAY[
    'civic_spaces.uphold_appeal(uuid, text)',
    'civic_spaces.reject_appeal(uuid, text)'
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
