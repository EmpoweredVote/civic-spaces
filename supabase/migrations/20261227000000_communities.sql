-- ============================================================================
-- Communities — Phase 20-01
-- 2026-12-27
--
-- A community is a member-led private space that borrows the slice machinery:
-- its own feed, posts, replies and (Phase 21) a calendar, joined by invitation
-- rather than by where you live. `communities` is a row ON TOP OF a `slices`
-- row, so everything the forum already keys on `slice_id` — posts, replies,
-- threads, notifications, flags, the moderation queue, the suspension gate,
-- realtime — works on day one with no second copy of any of it.
--
-- Design: .planning/phases/20-communities/20-DESIGN.md
--
-- 🔴 EV VOLUNTEERS KEEPS slice_type = 'volunteer' HERE, DELIBERATELY.
--    ev-accounts resolves that space with findActiveSliceForGeoid('volunteer',
--    'VOLUNTEER') on every /assign. Flip the type before they stop calling
--    assignVolunteerIfEligible and the engine finds no row, CREATES A SECOND
--    volunteer slice, and starts adding members to the wrong space — silently.
--    The flip is increment A1, after ev-accounts deploys. See design §7.2.
--
-- 🔴 NO WRITE POLICY AND NO WRITE GRANT ON EITHER TABLE, for the same reason
--    slice_members has none: the absence IS the gate. Membership and moderator
--    rows are written by the ev-accounts engine today, and from 20-02 by
--    SECURITY DEFINER functions only. Do not "complete" these tables.
--
-- 🔴 NO PRODUCTION USER ID IN THIS FILE. EmpoweredVote/civic-spaces is public.
--    This migration creates slices and communities rows (a slug and a name,
--    which are not secrets). The user-keyed rows — membership and moderators —
--    are applied by hand and recorded in the phase's verification doc.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. The vocabulary gains 'community'.
--    PUBLIC_SLICE_TYPES and SPLITTABLE_SLICE_TYPES deliberately do NOT (C7):
--    a new slice type is private and unsplittable by default, which is what a
--    community wants. check:write-access 63 pins that.
-- ---------------------------------------------------------------------------
ALTER TABLE civic_spaces.slices DROP CONSTRAINT slices_slice_type_check;
ALTER TABLE civic_spaces.slices ADD CONSTRAINT slices_slice_type_check
  CHECK (slice_type = ANY (ARRAY['federal', 'state', 'county', 'city', 'unified', 'volunteer', 'community']));

-- ---------------------------------------------------------------------------
-- 2. The tables.
-- ---------------------------------------------------------------------------
CREATE TABLE civic_spaces.communities (
    id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
    slice_id    uuid        NOT NULL UNIQUE REFERENCES civic_spaces.slices(id) ON DELETE CASCADE,
    slug        text        NOT NULL UNIQUE,
    name        text        NOT NULL,
    tagline     text,
    description text,
    icon_url    text,
    allow_member_display boolean NOT NULL DEFAULT false,
    roster_visibility    text    NOT NULL DEFAULT 'anonymous'
                                 CHECK (roster_visibility IN ('anonymous', 'members')),
    created_by  text        NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE civic_spaces.community_moderators (
    community_id uuid        NOT NULL REFERENCES civic_spaces.communities(id) ON DELETE CASCADE,
    user_id      text        NOT NULL,
    can_invite   boolean     NOT NULL DEFAULT true,
    granted_by   text        NOT NULL,
    granted_at   timestamptz NOT NULL DEFAULT now(),

    PRIMARY KEY (community_id, user_id)
);

COMMENT ON TABLE civic_spaces.communities IS
  'Member-led private spaces. One row per community, pointing at the slices row that carries its forum. Writes are by SECURITY DEFINER only; the absence of a write policy is the gate.';
COMMENT ON COLUMN civic_spaces.communities.icon_url IS
  'NULL until an asset is licensed. A community renders name-only; a null icon is the common case, not an error state.';
COMMENT ON COLUMN civic_spaces.communities.allow_member_display IS
  'Outward: may a member advertise this community on their profile at all. False overrides any member setting (20-04).';
COMMENT ON COLUMN civic_spaces.communities.roster_visibility IS
  'Inward: who may enumerate the membership. anonymous (default) = nobody but a moderator; members = any member (20-03). Independent of allow_member_display, and never collapsed into it.';
COMMENT ON TABLE civic_spaces.community_moderators IS
  'Per-community moderators. Separate from civic_spaces.moderators, which stays the flat global list feeding the platform Moderation Queue. The two are never joined: a moderator here has no platform-wide power.';

-- ---------------------------------------------------------------------------
-- 3. RLS. Read-only, scoped to what the caller already holds.
-- ---------------------------------------------------------------------------
ALTER TABLE civic_spaces.communities          ENABLE ROW LEVEL SECURITY;
ALTER TABLE civic_spaces.community_moderators ENABLE ROW LEVEL SECURITY;

-- A member reads the communities they belong to, and nothing else. No DEFINER
-- is needed: the join is to their OWN slice_members rows, which is all C2 lets
-- them see anyway.
CREATE POLICY "communities_select_member"
    ON civic_spaces.communities
    FOR SELECT
    TO authenticated
    USING (
        slice_id IN (
            SELECT slice_id FROM civic_spaces.slice_members
            WHERE user_id = civic_spaces.current_user_id()
        )
    );

-- A member reads their own moderatorships. The roster — who ELSE moderates —
-- is 20-03's DEFINER RPC, not a widened policy here.
CREATE POLICY "community_moderators_select_own"
    ON civic_spaces.community_moderators
    FOR SELECT
    TO authenticated
    USING (user_id = civic_spaces.current_user_id());

-- 🔴 REVOKE BEFORE GRANT, and from PUBLIC and anon explicitly. `anon` holds USAGE
--    on this schema since Phase 18, so RLS alone is one mechanism where this repo's
--    precedent is two — `20260902000040` revokes beside its own CREATE TABLE for
--    exactly this reason. A community's name and tagline are not secrets, but its
--    EXISTENCE is: the PTA case is a list of parents at a named school.
--    ⚠ A REVOKE that cannot revoke does not error, it emits a NOTICE — which is why
--    the readback below asserts the privilege rather than trusting this line.
REVOKE ALL ON civic_spaces.communities          FROM PUBLIC, anon;
REVOKE ALL ON civic_spaces.community_moderators FROM PUBLIC, anon;

GRANT SELECT ON civic_spaces.communities          TO authenticated;
GRANT SELECT ON civic_spaces.community_moderators TO authenticated;

-- Both readers — the RLS policy and useCommunities — filter on user_id alone, and
-- the primary key leads with community_id. This is the table that grows with the
-- number of communities, so the index is cheaper now than as a second migration.
CREATE INDEX community_moderators_user_id_idx
  ON civic_spaces.community_moderators (user_id);

-- ---------------------------------------------------------------------------
-- 4. Braver Angels — a 'community' slice from birth, which the ev-accounts
--    engine never touches.
-- ---------------------------------------------------------------------------
INSERT INTO civic_spaces.slices (slice_type, geoid)
VALUES ('community', 'BRAVER_ANGELS');

INSERT INTO civic_spaces.communities (slice_id, slug, name, tagline, created_by)
SELECT id, 'braver-angels', 'Braver Angels',
       'Coordinating meetings and debates across the alliance',
       'system'
FROM civic_spaces.slices
WHERE slice_type = 'community' AND geoid = 'BRAVER_ANGELS';

-- ---------------------------------------------------------------------------
-- 5. EV Volunteer Team — a communities row over the EXISTING volunteer slice.
--    The rename lives here, as a row value, instead of in six hardcoded
--    strings in src/. The slice's type is NOT changed; see the header.
-- ---------------------------------------------------------------------------
--    icon_url is Empowered.vote's own favicon, served by this app from /public — an
--    app-relative path, not a hosted asset. A community with a mark of its own would
--    carry an absolute URL here. It is EV's asset and EV's community, which is why
--    this one has a mark and Braver Angels does not.
INSERT INTO civic_spaces.communities (slice_id, slug, name, tagline, icon_url, created_by)
SELECT id, 'ev-volunteers', 'EV Volunteer Team',
       'Where the Empowered.vote volunteer team plans, shares updates and asks for help',
       '/favicon.png',
       'system'
FROM civic_spaces.slices
WHERE slice_type = 'volunteer' AND geoid = 'VOLUNTEER';

-- ---------------------------------------------------------------------------
-- 6. Post-verify. Two communities, one volunteer slice, read-only grants.
--    A readback inside the migration is cheaper than discovering any of this
--    from the UI afterwards.
-- ---------------------------------------------------------------------------
DO $verify$
DECLARE
  v_communities integer;
  v_volunteer   integer;
  v_badgrant    integer;
BEGIN
  SELECT count(*) INTO v_communities FROM civic_spaces.communities;
  IF v_communities <> 2 THEN
    RAISE EXCEPTION 'expected exactly 2 communities, found %', v_communities;
  END IF;

  SELECT count(*) INTO v_volunteer FROM civic_spaces.slices
   WHERE slice_type = 'volunteer' AND geoid = 'VOLUNTEER';
  IF v_volunteer <> 1 THEN
    RAISE EXCEPTION 'expected exactly 1 (volunteer, VOLUNTEER) slice, found % — A1 may have run out of order', v_volunteer;
  END IF;

  -- 🔴 `authenticated` holds SELECT and nothing else, and NOBODY ELSE holds
  --    anything. The earlier form of this check filtered on `privilege_type <>
  --    'SELECT'`, so it could not see a SELECT grant to `anon` — the one grant that
  --    would publish a private community's existence. Read the grantee too.
  SELECT count(*) INTO v_badgrant
    FROM information_schema.role_table_grants
   WHERE table_schema = 'civic_spaces'
     AND table_name IN ('communities', 'community_moderators')
     AND grantee <> 'postgres'
     AND NOT (grantee = 'authenticated' AND privilege_type = 'SELECT');
  IF v_badgrant > 0 THEN
    RAISE EXCEPTION 'an unexpected grant exists on the new tables (% rows) — authenticated gets SELECT and nobody else gets anything', v_badgrant;
  END IF;
END
$verify$;
