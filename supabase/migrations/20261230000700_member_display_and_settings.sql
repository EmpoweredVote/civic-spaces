-- ============================================================================
-- Member display, and a community's settings — Phase 20-02, plan 3 task 8
-- 2026-12-30
--
-- The invitation card promises: "Your membership stays off your profile unless
-- you turn it on." Plan 2 kept that promise by having no switch at all; this is
-- the switch, built as §8.8 and the phase design §7.5 already specified it.
--
-- Design: docs/superpowers/specs/2026-12-29-community-consoles-and-governance-design.md §8.8
--         .planning/phases/20-communities/20-DESIGN.md §7.5
--
-- 🔴 ANTI-GOAL 1 IS WHAT THIS FILE IS FENCING. "If several members of a private
--    community display it publicly, the community's existence and a partial
--    roster become readable by anyone — for the PTA case that is a list of
--    parents at a named school." One member must not be able to out a group.
--
-- 🔴 THE ABSENCE OF A ROW IS THE DEFAULT AND THE SAFE STATE. There is no
--    `is_displayed boolean DEFAULT false`: a row exists only where a member
--    turned it on, so a bug that loses rows fails CLOSED, and the card's promise
--    is true of a database that has never heard of this table.
--
-- 🔴 EFFECTIVE DISPLAY IS ALL THREE TERMS, SERVER-SIDE, IN ONE FUNCTION:
--      1. communities.allow_member_display   — the community's veto, default false
--      2. a community_member_display row     — the member's own choice
--      3. the viewer satisfies its scope     — 'public' always; 'friends' only to
--                                              an accepted friend
--    A client that receives the row has already received it. check:write-access 122.
--
-- ⛔ AND DO NOT "FIX" useProfileSlices. It reads another member's slice_members
--    and gets zero rows, which is what keeps membership off profiles today. The
--    phase design names that as the trap. The display path is this DEFINER,
--    never a relaxed policy.
--
-- 🔑 `roster_visibility` (inward: who may enumerate the membership) and
--    `allow_member_display` (outward: may a member advertise this community at
--    all) are INDEPENDENT and are never collapsed into one control.
--
-- ⛔ NO COMMUNITY-WIDE "any member may invite" SWITCH. §8.3 scopes it out of this
--    increment: a column, a DEFINER branch and a guard for a case neither alpha
--    community has asked for.
-- ============================================================================

BEGIN;

CREATE TABLE civic_spaces.community_member_display (
    community_id uuid NOT NULL REFERENCES civic_spaces.communities(id) ON DELETE CASCADE,
    user_id      text NOT NULL,
    scope        text NOT NULL CHECK (scope IN ('friends', 'public')),
    created_at   timestamptz NOT NULL DEFAULT now(),

    PRIMARY KEY (community_id, user_id)
);

COMMENT ON TABLE civic_spaces.community_member_display IS
  'A member has chosen to show this community on their profile. THE ABSENCE OF A ROW IS THE DEFAULT AND THE SAFE STATE — there is no "off" value to get wrong. communities.allow_member_display overrides any row here.';

ALTER TABLE civic_spaces.community_member_display ENABLE ROW LEVEL SECURITY;

-- One policy: a member reads their OWN choices. Reading anyone else's is
-- profile_communities' job, which applies the other two terms as well.
CREATE POLICY community_member_display_select_own ON civic_spaces.community_member_display
  FOR SELECT TO authenticated
  USING (user_id = civic_spaces.current_user_id());

REVOKE ALL ON civic_spaces.community_member_display FROM PUBLIC, anon;
GRANT SELECT ON civic_spaces.community_member_display TO authenticated;

-- ---------------------------------------------------------------------------
-- 1. A member's own switch.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION civic_spaces.set_community_display(
    p_community_id uuid,
    p_scope        text
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_caller   text := civic_spaces.current_user_id();
  v_slice_id uuid;
BEGIN
  -- 🔑 GATED, THOUGH leave_community IS NOT, AND THE DIFFERENCE IS THE
  --    DIRECTION. Leaving withdraws something; this PUBLISHES a private
  --    community's existence to the member's friends or to anyone. A suspended
  --    member turning their membership on is anti-goal 1 performed by the one
  --    account the platform has already judged.
  IF NOT connect.caller_may_write() THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  SELECT c.slice_id INTO v_slice_id
    FROM civic_spaces.communities c WHERE c.id = p_community_id;

  IF v_slice_id IS NULL
     OR NOT EXISTS (SELECT 1 FROM civic_spaces.slice_members
                     WHERE slice_id = v_slice_id AND user_id = v_caller) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  -- 🔴 NULL DELETES THE ROW. "Off" is the absence of a row, everywhere.
  IF p_scope IS NULL THEN
    DELETE FROM civic_spaces.community_member_display
     WHERE community_id = p_community_id AND user_id = v_caller;
    RETURN;
  END IF;

  IF p_scope NOT IN ('friends', 'public') THEN
    RAISE EXCEPTION 'that is not a visibility option';
  END IF;

  INSERT INTO civic_spaces.community_member_display (community_id, user_id, scope)
  VALUES (p_community_id, v_caller, p_scope)
  ON CONFLICT (community_id, user_id) DO UPDATE SET scope = EXCLUDED.scope;
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. What a profile may show about someone.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION civic_spaces.profile_communities(p_user_id text)
RETURNS TABLE (community_id uuid, name text, slug text)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_viewer text := civic_spaces.current_user_id();
BEGIN
  RETURN QUERY
  SELECT c.id, c.name, c.slug
    FROM civic_spaces.community_member_display d
    JOIN civic_spaces.communities c ON c.id = d.community_id
   WHERE d.user_id = p_user_id
     -- 🔴 THE FOURTH TERM, AND IT IS NOT OPTIONAL: THEY MUST STILL BE A MEMBER.
     --    Without it a REMOVED member's profile went on telling every signed-in
     --    visitor that this private community exists and that they are in it --
     --    forever, and with no way to tell that state from an honest one.
     --    Anti-goal 1, performed by the account the community had just judged.
     --    It fails safe for a row orphaned ANY way: removal, `leave_community`
     --    (already applied, still leaves its row), or a future path nobody has
     --    written yet. The deletes in those functions are hygiene; this is the gate.
     AND EXISTS (
       SELECT 1
         FROM civic_spaces.slice_members sm
         JOIN civic_spaces.communities c2 ON c2.slice_id = sm.slice_id
        WHERE c2.id = d.community_id
          AND sm.user_id = p_user_id
     )
     AND (
       -- 🔑 VIEWING YOUR OWN PROFILE shows your own choices regardless of terms
       --    1 and 3, so the person who set the switch can see its state. It
       --    discloses nothing: they already know they are a member.
       v_viewer = p_user_id
       OR (
         -- 1. the community's veto
         c.allow_member_display
         -- 3. and the viewer satisfies the scope
         AND (
           d.scope = 'public'
           OR (
             d.scope = 'friends'
             AND EXISTS (
               SELECT 1 FROM civic_spaces.friendships f
                WHERE f.status = 'FRIEND'
                  AND ((f.user_low = v_viewer AND f.user_high = p_user_id)
                    OR (f.user_low = p_user_id AND f.user_high = v_viewer))
             )
           )
         )
       )
     )
   ORDER BY c.name;
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. A community's two settings.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION civic_spaces.set_community_settings(
    p_community_id       uuid,
    p_roster_visibility  text,
    p_allow_member_display boolean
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

  IF NOT EXISTS (
        SELECT 1 FROM civic_spaces.community_moderators
         WHERE community_id = p_community_id AND user_id = v_caller
      )
     AND NOT EXISTS (SELECT 1 FROM civic_spaces.moderators WHERE user_id = v_caller)
  THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  IF p_roster_visibility NOT IN ('anonymous', 'members') THEN
    RAISE EXCEPTION 'that is not a roster option';
  END IF;

  UPDATE civic_spaces.communities
     SET roster_visibility    = p_roster_visibility,
         allow_member_display = p_allow_member_display
   WHERE id = p_community_id;

  -- ⚠ NO action_log ROW. A settings change is not a moderation action, and the
  --   trail's vocabulary is deliberately small — action_log_action_check does not
  --   carry one. This is the obvious next thing to add; adding it would mean
  --   deciding what a community's History says about its own settings, which is
  --   a product question nobody has asked yet.
  --   🔴 The one thing a settings change must NOT do is rewrite the past:
  --      flipping roster_visibility leaves every past removal's stored
  --      subject_named untouched. See 20261230000000's header.
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. Grants and readback.
-- ---------------------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION civic_spaces.set_community_display(uuid, text)                  FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION civic_spaces.profile_communities(text)                          FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION civic_spaces.set_community_settings(uuid, text, boolean)        FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION civic_spaces.set_community_display(uuid, text)                   TO authenticated;
GRANT EXECUTE ON FUNCTION civic_spaces.profile_communities(text)                           TO authenticated;
GRANT EXECUTE ON FUNCTION civic_spaces.set_community_settings(uuid, text, boolean)         TO authenticated;

DO $verify$
DECLARE
  v_sig text;
BEGIN
  FOREACH v_sig IN ARRAY ARRAY[
    'civic_spaces.set_community_display(uuid, text)',
    'civic_spaces.profile_communities(text)',
    'civic_spaces.set_community_settings(uuid, text, boolean)'
  ] LOOP
    IF has_function_privilege('anon', v_sig, 'EXECUTE') THEN
      RAISE EXCEPTION 'anon can execute % — the REVOKE did not take', v_sig;
    END IF;
    IF NOT has_function_privilege('authenticated', v_sig, 'EXECUTE') THEN
      RAISE EXCEPTION 'authenticated cannot execute % — the GRANT did not take', v_sig;
    END IF;
  END LOOP;

  IF has_table_privilege('anon', 'civic_spaces.community_member_display', 'SELECT') THEN
    RAISE EXCEPTION 'anon can read community_member_display';
  END IF;

  -- The default is the ABSENCE of a row, so the table starts empty and the
  -- invitation card's promise is true of it on the day it is created.
  IF (SELECT count(*) FROM civic_spaces.community_member_display) <> 0 THEN
    RAISE EXCEPTION 'community_member_display is not empty on creation';
  END IF;
END;
$verify$;

COMMIT;
