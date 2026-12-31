# Community consoles and governance: a protected public conversation

**Date:** 2026-12-29
**Status:** ✅ **APPROVED by Chris, 2026-12-29.** Next step is the implementation plan
(`superpowers:writing-plans`). Nothing in §12 is outstanding.
**Revised** the same day, after the rest of the brainstorm: the console's placement (§8.1), the
two admin tiers (§8.1, §8.5), the moderation vocabulary as a table (§8.7, C14), the invitation
card's final wording (§8.3), and what the name columns do and do not allow (C11).
**Extends:** `.planning/phases/20-communities/20-DESIGN.md` §7.3–§7.5.
**Carries forward:** `docs/superpowers/specs/2026-12-10-group-invites-and-moderators-design.md`
§12 (invites are in-product, not links) and §13.3 (the lookup is open to every Connected
account). Those are Chris's rulings and are not reopened here.
**Replaces increments:** Phase 20's 20-02 (invites), 20-03 (the roster) and 20-04 (member
profile display) collapse into this one.

---

## 1. Intent, and why now

Phase 20-01 shipped and is live: a community is a row, EV Volunteer Team and Braver Angels are
both `civic_spaces.communities` rows over `slices` rows, and the nav reads the list. What it did
not ship is any way for a human being to put a second person into one.

Measured in production on 2026-12-29:

| | Braver Angels | EV Volunteer Team |
|---|---|---|
| `slices.slice_type` | `community` | `volunteer` — A1 still outstanding |
| members | 1 | 6 |
| community moderators | 1 | 2 |
| `icon_url` | NULL (by decision, §7.7 of the phase design) | set |

`civic_spaces.community_invites` does not exist. The only way anyone joins Braver Angels today is
a row written by hand into production by an agent session — which is how both of its user-keyed
rows got there on 2026-12-28. That is the thing this design removes.

**Why the full console now, rather than the smallest thing that works.** Chris, 2026-12-29:

> "These communities are being created as our alphas in order to build these tools so that we can
> scale. I'd rather fix the tools now before we invite people — much of Civic Spaces development
> has been 'furniture before the house', but that's because adding the furniture once someone has
> moved into the house creates a lot more headache/pain to our alpha communities."

Retrofitting governance onto a community people already live in means asking alpha members to
absorb a rule change they did not sign up for. Two communities with seven people between them is
the cheapest moment this will ever be.

---

## 2. The shape: a protected public conversation

This is the sentence the whole design hangs on. Chris, 2026-12-29:

> "The goal is not to create complete privacy as much as create a protected 'public'
> conversation. The protection means most can't read it, but the impetus there is protecting
> identities, not abandoning our 'public' conversation shape."

A community is **not** a private room that EV cannot enter. It is the same public conversation EV
runs everywhere, with a controlled audience, so that a member can speak without it following them
out. Four things follow directly, and each of them is load-bearing:

1. **The content standard inside a community is EV's, not the moderator's.** A community
   moderator enforces our rules in their space; they do not get to set different ones. This is
   what makes "removing opinions they disagree with" a violation of a stated standard rather than
   a matter of taste — and therefore something a record can be read against.
2. **EV admins can read any community**, and that reach is **stated in the product, up front**,
   where someone decides whether to accept an invite. Nobody discovers it afterwards.
3. **The identity protections are untouched by this.** §7.5's fence — one member must not be able
   to out a group by displaying their membership publicly — and `roster_visibility` defaulting to
   `anonymous` are both identity protection. Chris's reframing removes secrecy *from EV*, which
   was never what either of those was for.
4. **More power means more scrutiny**, at every level. Chris, 2026-12-29: *"In general, though,
   both in our government and at EV, those with more power also have more scrutiny."* So a
   community moderator's actions are visible to that community's members; an EV admin's reads and
   removals are logged and are at least as legible as a moderator's.

### 2.1 What this is a stop-gap for

Chris, 2026-12-29, recorded so the alpha shape is not mistaken for the final one:

> "Eventually, we will also have a 'Community Council' feature, which remembers/documents bad
> actions and then presents them to a 'jury' to vote on. It's inspired by the Tribunal work that
> was explored while I was at Riot. That's a significant feature and outside our current scope,
> but in order for us to scale to thousands or millions of communities, we also need to scale our
> moderation checks beyond this Super-Admin backstop we are currently putting in place."

**Out of scope here**, and explicitly so. But it changes one decision inside scope: the record of
moderator actions is the substrate a Council would later read, so **reasons are captured as
required data, not as an optional notes field**. A prose field nobody was forced to fill is a
blank row with a timestamp, and no jury can read it.

---

## 3. Goals

1. A community moderator runs their community without a developer: invites, removals,
   co-moderators, settings. Chris, 2026-12-29: *"The moderator runs it entirely — we just stand
   it up — but super-admins such as myself can still oversee / make changes."*
2. **Standing a community up is a form, not a migration.** Community #3 costs an EV admin five
   minutes and costs this repo nothing.
3. A person removed from a community, or whose post is removed, is **told why** and can **appeal
   to EV**.
4. A community's own members can see what its moderators have done, and why.
5. An EV admin can read inside any community when they judge it necessary, logged.
6. Every surface built here works at a thousand communities as written — paginated and
   searchable from the first commit, never a flat list.

## 4. Non-goals

- The Community Council and its jury (§2.1).
- Email invitations to people with no EV account — that is 20-05 and it is ev-accounts' half.
- Account creation, referral codes and the Connect tier. Chris deferred these on 2026-12-10 and
  they stay deferred: *"There are real repercussions to connecting your account that I want to
  make sure aren't glossed over."*
- Member-created communities. An EV admin stands every community up in this design.
- A1 (ev-accounts ceasing to call `assignVolunteerIfEligible`). It remains a prerequisite for
  **EV Volunteers** joining this machinery, not for the machinery itself. See §6.
- Suspension and platform-wide moderation beyond filling the existing queue.

## 5. Anti-goals — things that would make this a failure even if it shipped

- **A community whose existence or membership leaks to people outside it.** The identity
  protection is the product; the §7.5 fence and `roster_visibility` must come out of this intact.
- **A moderator action with no reason attached**, anywhere, by any route.
- **An admin read that leaves no trace.** The log is what makes the reach legitimate rather than
  merely available.
- **Naming a member in a removal announcement in a community that chose an anonymous roster** —
  see §8.4.
- **A second audit trail.** Community moderators and platform moderators share one.
- **A flat list anywhere.** A nav list, a roster or an admin console that assumes a small number
  is furniture that has to be rebuilt the first time it is used in anger.

---

## 6. Constraints, all measured 2026-12-29 unless noted

**C1 — `civic_spaces.moderators` holds ZERO rows.** Nobody is a platform moderator. The shield in
`AppShell` renders for nobody, and `get_mod_queue` reaches nobody. 0 flags are pending, so this is
latent rather than actively broken. 🔴 **Filling this table is a precondition of this design, not
a follow-on**: the appeal path, the flag queue and the super-admin flag all land there.

**C2 — `public.admin_users` must not be read live.** It holds 3 admins, 1 of them `super_admin`,
and grants `SELECT, INSERT, UPDATE, DELETE` to **both `authenticated` and `anon`**. RLS is enabled
with **zero policies**, which is the only thing holding it shut. Nothing is exploitable today, but
one added permissive policy turns `anon` into a super-admin. It is also not this app's table.
🔴 The super-admin flag lives in **our** schema and is seeded from `admin_users` once, at apply
time, never read from it live. Report the grants to ev-accounts separately.

🟢 **The seed key is sound, measured 2026-12-29.** `admin_users` is `(user_id uuid, created_at,
super_admin boolean)`, and **all 3 rows join cleanly to `civic_spaces.connected_profiles` on
`user_id`** — 3 of 3 matched, 1 of 1 for the super_admin row. So an id-shape mismatch is ruled
out (`feedback_id_shape_is_not_existence`).
🔴 **But the join being sound is not a reason to seed from it.** Two of the three are platform
moderators and the third is not (§12.1): the table answers *who administers something at EV*,
which is a different question. **Seed the two named accounts by sub-select on `display_name`**,
one statement, no production id typed into the migration (C12), and **read the counts back before
COMMIT — exactly 2 moderator rows, exactly 1 super-admin.** A seed verified on "it did not error"
is not verified (`feedback_revoke_that_cannot_revoke_is_silent`).

**C3 — the member lookup already exists and is already correct.** `discoverable_members` (ev-accounts
`CA_0749`, live since 2026-12-16) returns `user_id, display_name, avatar_url, tier` and hides
suspended accounts **on the server**, because the client may no longer read `is_suspended`.
`useMemberSearch` calls it on both arms. Build invites on it; do not add a second search.

**C4 — `connected_profiles` exposes five columns to `authenticated`.** `user_id`, `display_name`,
`avatar_url`, `tier`, `created_at`. Selecting *or filtering on* `account_standing`,
`is_suspended`, `updated_at` or `ui_theme` is a `42501` for the whole request. The viewer's own
standing comes from `my_profile_standing()`.

**C5 — every new `SECURITY DEFINER` in `civic_spaces` is anon-callable the moment it is created.**
Postgres grants EXECUTE to PUBLIC by default and `anon` resolves this schema since Phase 18.
`REVOKE EXECUTE FROM PUBLIC, anon` beside each `CREATE FUNCTION`, or `check:anon-read` 3a goes red
— correctly. The anon-executable DEFINER set must stay exactly the four public RPCs.

**C6 — `action_log` already exists** with `moderator_id, action, target_type, target_id, flag_ids,
notes`, RLS'd to moderators. §10.2 of the phase design proposed a nullable `community_id` so the
two authorities share one trail. That is adopted here.

**C7 — `get_mod_queue` and `mod_action` are `SECURITY DEFINER` owned by `postgres`, which holds
BYPASSRLS.** `get_mod_queue` joins flags to posts with **no slice scoping**, so a flagged post
inside a private community already surfaces to the platform queue. `FlagButton` renders on every
post and reply for any signed-in non-author, communities included. 🔴 `mod_action`'s body runs
with every policy in this schema skipped — **do not add a new class of caller to it**. Community
removal is its own narrow function (§8.4).

**C8 — `notifications.event_type` is `CHECK (event_type IN ('reply', 'friend_request',
'friend_accepted', 'warn'))`.** Each new event type is a constraint change.

**C9 — `friendships` is the precedent to copy**, not an invite-code table: a `status` column
(`REQ_LOW`/`REQ_HIGH`/`FRIEND`), a pending row that becomes real only on acceptance, and UI for it
already in the app.

**C10 — A1 is ev-accounts' and has never been asked for.** EV Volunteers keeps
`slice_type = 'volunteer'` until they stop calling `assignVolunteerIfEligible`; flipping first
makes their engine create a **second** volunteer slice silently. 🔴 Worse, our standing note to
them — `docs/ACCOUNTS-TEAM-NOTE-civic-spaces-invites-and-moderators-2026-12-10.md` §3 — asks them
*not* to change that contract because we were building on it. Chris's 2026-12-27 decision reverses
that, and the reversal has not been sent. **Braver Angels does not depend on A1**; everything here
can be built and shipped against it.

**C11 — ADR 0007: display `username` unconditionally; never read or display `legal_name`.** The
Accounts API already resolves the right name per tier. The roster returns `display_name` and
`tier`, and the pseudonym/real-name distinction falls out for free.

🔑 **There is nothing here to branch on, measured 2026-12-29.** `civic_spaces.connected_profiles`
has nine columns — `user_id`, `display_name`, `account_standing`, `created_at`, `updated_at`,
`avatar_url`, `tier`, `is_suspended`, `ui_theme` — and `legal_name` is not one of them;
`grep legal_name src` is empty across the repo. So every name this design renders, the moderator
byline on the invitation included, is `display_name` and nothing else. Chris asked that the byline
read his handle normally and his real name once his account is Empowered: **that is already the
contract and it needs no code here**, because ADR 0007 puts the resolution upstream — Connected
resolves to `display_name`, Empowered to the public identity the member consented to.
🔴 **Unverified, and it is ev-accounts' to answer:** all **6** rows in our mirror are `connected`
(0 empowered, 0 inform), so the path has never run, and ADR 0007 records Empowered `username` as
resolving to `candidate_page_slug` — a slug, not necessarily a person's name. Whether empowering
an account makes that byline read "Chris Cantrell" is a **question for ev-accounts**, carried in
the same note as the A1 reversal (C10). Never close the gap from this side with a `tier` branch or
a second name column.

**C12 — this repo is public.** No production user id in any committed file, migrations included.
A DEFINER taking the id as an argument at call time has no such problem, which is one of the
reasons §8.2 exists.

**C13 — `check:place-entry` 8, `check:write-access` 63 and 82, and `check:anon-read` 3a** all have
opinions about this work. §10 lists what each is owed.

**C14 — the moderation vocabulary is a CHECK constraint mirrored by a hardcoded array, and that
is the opposite of scalable.** `flags.category` is
`CHECK (category IN ('spam','harassment','misinformation','other'))`
(`20260328200000_phase5_moderation.sql:23`), and `CATEGORY_OPTIONS` in `ModeratorQueue.tsx`
is a literal TypeScript array mirroring it by hand. Adding a category today is a migration, a
deploy and a chance for the two copies to drift. Chris, 2026-12-29: *"we should make our best
guess as to the problems we will encounter and create a system that is dynamic enough to respond
and scale."* §8.7 answers that constraint.

---

## 7. Approaches

All three assume §2's shape and Chris's prior rulings; they differ only in how much of
"repeatable" lands in this increment.

**A. Membership only.** `community_invites`, accept/decline/leave, `appoint_moderator`, an
Invitations surface, invite-from-search and invite-from-friends. A moderator can fill and staff
their community without us. **Rejected:** standing up community #3 is still a migration plus two
hand-applied production rows. It makes the second half easy and leaves the first half with a
developer, which is not the stated goal.

**B. Membership plus the standing-up.** A, plus `create_community` as a super-admin DEFINER so
community #3 is a form. **Rejected, though it was the recommendation**: it gets the creation path
right and still leaves removal, reasons, appeals and admin reach to a later increment — which
means they would be retrofitted onto communities that already have members. That is the specific
cost Chris's §1 quote is about.

**C. The full console — CHOSEN.** Everything in B, plus the accountability half: removal with
required reasons, the shared trail, appeals into the existing queue, admin reach, and the
member-facing governance surface. Absorbs 20-03 and 20-04. Chris chose this on 2026-12-29, over
the recommendation, on the argument in §1.

---

## 8. The design

### 8.1 Four roles, three consoles

The roles are a ladder, each adding to the one below it. Chris settled the split on 2026-12-29.

| Role | Holds | Who, today |
|---|---|---|
| **Member** | read and write inside their own communities | everyone invited |
| **Community moderator** | invite, remove, appoint co-moderators, settings — **inside one community** | 1 in Braver Angels, 2 in EV Volunteers |
| **Platform moderator** | the above, plus flags and appeals **across all communities** | **2**: `Kades` and `chrisandrewsedu` (Chris, 2026-12-29). ⛔ Not `EmpoweredDeb` — a `public.admin_users` row is an EV admin, not a Civic Spaces moderator; see §12.1 |
| **Super-admin** | the above, plus create a community, read inside any community, appoint platform moderators | Chris alone |

🔑 Chris on the second row of that pair, 2026-12-29: *"I trust Chris Andrews enough to be a super
admin. It just hasn't made sense to upgrade him, yet… We can keep Chris Andrews moderation
privileges the same for now."* So the split is not a judgement about him; it is the narrowest set
that still staffs the appeal queue, and **widening it later is one row** (§8.5).

**The community console is a Manage tab inside the community**, not a separate destination.
Chris picked this on 2026-12-29 over a `/moderate/:slug` route and over an overlay: a moderator
manages the space they are standing in, and a route takes them out of it to do so. Three groups,
not six flat sub-tabs (his click, same day):

- **People** — the roster with remove-and-say-why; pending invites (sent, accepted, declined,
  revoke); co-moderators.
- **Settings** — `roster_visibility`, `allow_member_display`, who may invite.
- **History** — this community's action trail. 🔑 **The same surface the community's own members
  see**, under §2's fourth consequence; the moderator's view adds the controls, not the facts.

**The super-admin console is its own route**, and that is deliberate: it is the one surface whose
job is to look *across* communities, so it has no community to live inside. Create a community;
list and search all of them; open any one and read inside it, logged; per-community settings; the
trail across all communities; appoint and remove platform moderators.

**Flags and appeals stay in the existing `ModeratorQueue`** — extended with an appeal item type
beside a flag — because that surface already exists, and because a platform moderator who is not a
super-admin needs it without needing the rest of the admin route.

**Member surfaces.** Invitations, to accept or decline. Leave. And the community's **"How
communities work"** page: who moderates here, what has been removed and why, the plain statement
that EV admins can read this space, and what is recorded when one does (§8.3).

### 8.2 Standing a community up

`civic_spaces.create_community(p_name text, p_slug text, p_tagline text, p_first_moderator text)`
— `SECURITY DEFINER`, **super-admin only**, writing the `slices` row, the `communities` row and
the first `community_moderators` row in one transaction.

- The new slice is `slice_type = 'community'` with a generated `geoid`. It is **not** added to
  `PUBLIC_SLICE_TYPES` or `SPLITTABLE_SLICE_TYPES` — a new type is private and unsplittable by
  default, which is what we want (C7 of the phase design).
- `icon_url` is NULL and the row renders name-only. 🔴 **No Braver Angels image is committed to
  this repo until Chris says written permission exists** — their brand guide forbids extracting a
  symbol from the lockup, and EV has no counsel.
- This retires hand-applied production rows for community creation entirely (C12).

### 8.3 The way in

An invite is **a record and a notification**, never a link or a code — Chris's §12 ruling of
2026-12-10. An invite that names its recipient cannot be forwarded, screenshotted or outlive the
reason for it.

#### The invitation card — Chris's words, fixed

🔴 **This is the one piece of copy in this design that cannot be revised later**, and not because
it is hard to edit: changing it means changing the terms on people who already accepted on the
strength of it. It is the only place the promise in §2 is made to the person it is made about.
Chris chose the full-terms form on 2026-12-29 over two shorter drafts, and edited it. **Ship these
words.**

```
Braver Angels invited you
Moderated by Kades

WHO CAN READ THIS
 · Members of Braver Angels
 · EV admins

WHO CAN'T
 · Everyone else, signed in or not

HOW MODERATION WORKS
 · Moderators can remove posts and remove members
 · Every removal is shown to members, with the reason

Your membership stays off your profile unless you turn it on.

How communities work →

[ Accept ]   [ Decline ]
```

Five things in that card are decisions, not layout:

1. **"EV admins" carries no qualifier.** An earlier draft read *"EV admins — recorded each
   time"*. Chris cut it on 2026-12-29: *"recorded each time wasn't very clearly explained."*
   🔴 **The logging is not cut** — §8.5 is unchanged and admin reads are still logged. What was cut
   is four words trying to carry it on a card with no room to explain them. **It moves to "How
   communities work,"** where what is recorded, and who reviews it, can be said in sentences.
2. **The moderator byline is generated from the moderator list, never written.** Chris's reason
   for the plural edit below applies to the byline too, and EV Volunteers already has two
   moderators, so the plural case is live today. One → *"Moderated by Kades"*. Two → *"Moderated
   by Kades and Jordan"*. Three or more → *"Moderated by Kades and 2 others"*. Each name is
   `display_name` and nothing else (C11); **no name is a literal in `src/`** —
   `check:write-access` **92** already goes red for a community display name in source, and the
   same rule governs a person's.
3. **"Moderators," plural and unnamed, in the moderation block.** Chris, 2026-12-29: *"there may
   be multiple moderators and you'd have to repeat that line or list them all out."* The byline
   says who; this block says what the role can do, and stays one sentence at any number of them.
4. **The moderation block states the power and the transparency together.** The reach is not worth
   stating without the check on it, and the check is not credible without the reach.
5. **The membership/profile line stands alone**, outside both lists. It answers a different
   question — what this community does to *your profile*, not who can read *this room* — and the
   two lists are about read access only.

A guard pins this copy, for the same reason `check:write-access` 49a/49b pin Chris's 2026-11
refusal wording verbatim: it is his sentence, it is load-bearing, and prose drifts silently
(§10).

- `community_invites`: `community_id`, `invitee_id`, `inviter_id`, `status`, `created_at`,
  `responded_at`. Modelled on `friendships` (C9).
- 🔴 **Keyed on the community, not the slice type.** The 12-10 spec's `INVITABLE_SLICE_TYPES`
  allowlist predates communities and said so: *"the communities project introduces the
  discriminator."* It has. "A `communities` row exists for this slice" cannot go stale the way a
  type check can, and it needs no second copy pinned by a guard.
- `accept_community_invite(invite_id uuid)`, `decline_community_invite(invite_id uuid)`,
  `leave_community(community_id uuid)` — all DEFINER, all revoked from PUBLIC and `anon` (C5),
  each validating that the invite belongs to the caller and is `pending`.
- Finding the person goes through `discoverable_members` (C3). Per Chris's ruling in the 12-10 spec §13.3 the
  lookup is open to every Connected account; **the grant gates the invite, not the search.**
- Who may invite: a moderator with `can_invite`. If a community later wants every member to
  invite, that is a column on `communities`, not a redesign. 🔑 **The Settings group ships the
  per-moderator toggle only** — the community-wide "any member may invite" switch is the later
  column, not part of this increment (my call; it is a column, a DEFINER branch and a guard for a
  case neither alpha community has asked for).
- `notifications.event_type` gains `community_invite` (C8).

🔴 **Membership writes are DISABLED for a community whose slice is not yet `slice_type =
'community'` — my call, and it is a correctness requirement, not a preference.** C10 is the
reason: the ev-accounts engine reconciles the volunteer roster on **every** `/assign`, deleting a
membership whose role grant is absent and re-inserting it where it is present. So against EV
Volunteer Team today, an accepted invite is silently deleted on the invitee's next `/assign`, and
a removal is silently undone **after** it has already been announced in History with a reason
attached. A member would be told they were removed, and still be in the room.

So the Manage tab's People group renders for EV Volunteer Team with invite, remove and leave
**disabled and explained** — *"EV Volunteers is still managed by the accounts system. Membership
here moves once that changes."* — until A1 lands. Braver Angels, already `slice_type =
'community'`, is unaffected and is where this increment is proven.
⚠️ This raises the price of the unsent A1 reversal (C10): it is no longer a tidy-up, it is the gate
on six people's moderators getting the console the other community gets on day one.

**Appointment, so a community can run without us.** `appoint_community_moderator` and
`remove_community_moderator`, DEFINER, enforcing: a community moderator may appoint only within
their own community; a platform moderator may appoint anywhere; **only a platform moderator may
create another platform moderator** (Chris's rule, 12-10 §5.8). The irreversibility of handing
someone the keys is stated **in the confirm step**, not in a tooltip.

### 8.4 The way out, and its accountability

**Every removal carries a required reason.** Not an optional notes field (§2.1). The reason
reaches the affected person in the notification that tells them it happened, and carries an
**Appeal** action.

- `community_remove_post(post_id uuid, reason text)` — its own narrow DEFINER authorising on
  `community_moderators` plus the post's `slice_id`. 🔴 **It is not `mod_action` and does not
  inherit its reach** (C7).
- `remove_community_member(community_id uuid, user_id text, reason text)` — DEFINER, authorising
  against `community_moderators`.
- Both write an `action_log` row carrying the new nullable `community_id` (C6), so one trail holds
  both authorities and the Council can later read it.

**A reason is a required key plus optional prose — my call.** `reason_key` is an FK into
`moderation_reasons` (§8.7) and is **NOT NULL**; `reason_note` is free text and may be empty. Both
land on the `action_log` row. The member-facing announcement shows the label, and the note beneath
it where one exists. The reasoning is that each half fails alone: a key-only reason resolves to
the word *"Other"* on a surface whose promise is *"every removal is shown to members, with the
reason"*, and prose-only gives a Community Council a free-text column to read, which is the §2.1
failure the required-reason rule exists to prevent.

**Removals are tombstones, not disappearances.** A removed post is replaced in the feed by a
visible marker naming who removed it and why; its replies stay. The same marker shape serves a
platform removal — if anything an EV removal is **more** legible than a moderator's, which is §2's
fourth consequence pointed upward.

🔴 **The data does not support that yet.** `posts` carries one `is_deleted` boolean and no
`deleted_by` and no reason, and `useDeletePost` — an author deleting their **own** post — sets
exactly the same bit `mod_action`'s `remove` sets. Three consequences, two of them my call:

- 🔑 **An author's own deletion is not a tombstone**, so the two must become distinguishable: a
  nullable `removed_by` and `reason_key` on `posts`, with the existing boolean left alone. A
  deletion is someone withdrawing their own words; a removal is an authority taking them down, and
  collapsing the two tells a reader a moderator acted when nobody did.
- 🔑 **Posts already removed stay invisible.** They carry no reason and no actor, so a tombstone
  for them would render an accusation with a blank subject. **No backfill**, and the guard asserts
  the null case renders nothing rather than an empty marker.
- ✅ **Tombstones are members-only. Chris, 2026-12-29: _"members-only tombstones for now."_** The
  five public geographic slices keep today's behaviour: `get_public_feed`, `get_public_post` and
  `get_public_replies` go on filtering `is_deleted = false`, so a removal is absent to a
  signed-out visitor rather than a marker naming a moderator and a reason. 🔑 **"For now" is the
  load-bearing half** — this is the reversible direction, and opening it later is a change to
  three RPCs. Going the other way would mean un-publishing a moderator's name from the open
  internet, which cannot be done. **`check:anon-read` must assert the absence**, or the first
  change to those RPCs opens it silently.

🔴 **Member removal follows the roster setting.** Announcing *"X was removed, for this reason"* to
a community whose `roster_visibility` is `anonymous` tells everyone X was a member. For a regular
poster that is no new information; for a lurker who never posted, the announcement is the only
thing that ever revealed they were in the room, and it arrives on their way out with a reason
attached. Chris chose, 2026-12-29: **named where `roster_visibility = 'members'`, unnamed —
"a member was removed, for this reason" — where it is `anonymous`.** The community still sees the
moderator's pattern, which is what the scrutiny is for, without undoing a setting it already made.

🔑 **How many surfaces the unnaming covers — my call, because the guard §10 asks for cannot be
written until this is a fixed number.** The announcement is not a separate object: it **is** the
History row, rendered member-side, plus a notification to the person it is about. So:

| Surface | In an `anonymous` roster |
|---|---|
| Member-facing History | unnamed — *"a member was removed"* |
| The notification to the removed member | named, to them, about them |
| Moderator's view of History, and the Manage tab | **named** — they must be able to act on it |
| Super-admin console and `action_log` itself | named |
| A tombstone on that member's own removed post | **named, and this is not a leak** — authorship is already on the post every member read |

The guard asserts the first row and nothing else. Writing it to assert "no name anywhere" would
go red on four correct surfaces, which is how a guard gets relaxed until it means nothing.

**The appeal lands in the queue we already have.** An appeal is an item in `get_mod_queue`
alongside a flag, with its own type, reusing `ModeratorQueue` rather than growing a second
surface. 🔴 That queue has zero moderators in it (C1).

✅ **An upheld appeal REVERSES the removal. Chris, 2026-12-29: _"upholding an appeal reinstates,
restores the post, and overrules the moderator."_** So the appeal is a real remedy, not a record
of having looked. Three things follow, and none of them is optional:

- `uphold_appeal(appeal_id uuid, reason_note text)` — DEFINER, platform moderator or above,
  writing the membership row back and/or clearing `removed_by` / `reason_key` on the post, in one
  transaction. 🔴 It is a platform moderator **writing into a community they do not moderate**, so
  its authorisation branch is the one place in this design where community scope is deliberately
  crossed. Test that branch directly; a UI that hides the button is not the gate.
- **Both sides are notified.** The reinstated member learns they are back; **the community
  moderator learns they were overruled, and why** — being reversed without being told is the
  thing that makes a moderator stop trusting the system they are volunteering inside.
- **The reversal is itself an `action_log` row and appears in the community's History**, named,
  under §2's fourth consequence: EV overruling a moderator is the highest-power act in this
  design and is therefore the most visible. The History entry has to read sensibly to the
  community's members, not only to us — *"EV reinstated a member Kades removed, for this
  reason"*, not a status code.

⚠️ `notifications.event_type` therefore gains **three** values, not one: `community_invite`
(§8.3), `appeal_decided`, `moderation_reversed`. Each is a CHECK-constraint change (C8).

### 8.5 Admin reach

An EV admin may read inside any community. Stated in the product where someone accepts an invite,
and on the community's governance page. Every use writes an `action_log` row — which protects the
admin as much as the member, and is the thing that makes the reach legitimate rather than merely
available.

**Who holds it:** super-admin only — Chris alone today — **not** every platform moderator and not
all three rows of `public.admin_users`. The narrowest set for the widest power. Both flags live on
`civic_spaces.moderators` in our own schema (an `is_platform` row, plus a `is_super_admin`
boolean), seeded once from `public.admin_users.super_admin` at apply time and never read from it
live (C2). Promoting Chris Andrews later is an `UPDATE` of one boolean, with no code change and no
migration — which is the point of keeping the two tiers separate rather than collapsing them
because there are currently two people.

**How the read happens — my call, and the reason the other two were rejected.** A super-admin
reads through **DEFINER functions that mirror the four public RPCs** —
`admin_community_feed`, `admin_community_post`, `admin_community_replies`, `admin_community_roster`
— each authorising on the super-admin flag and each writing its own trail row. Two alternatives
were considered and are worse:

- **Widening `posts_select_slice_member` and friends with a super-admin arm.** It puts a new arm
  in the core read path of *every* slice in the app, including the two sibling-shard policies that
  join `slices` twice, four weeks after a `USING (true)` on `slices` published a community's
  existence to every signed-in account. The blast radius is the whole forum; the feature is one
  person reading two communities.
- **Writing the admin a temporary `slice_members` row.** Cheapest to build and the worst outcome:
  it makes an admin indistinguishable from a member in the roster, the member count and the feed —
  so the one reach we promised to make legible becomes the one that is invisible by construction.

This is **not** the phase design's "second copy of the forum" anti-goal: these return the same row
shapes the existing hooks already render, so `PostCard`, `ReplyCard` and `ThreadView` are reused
unchanged. If that stops being true during the build, stop and say so — it is the signal that this
call was wrong.

**What logging means here, concretely**, since §8.3 moved the explanation onto the governance
page: an admin opening a community writes an `action_log` row with `community_id`, the admin's
id and the time. It is the same trail a moderator's removals land in (C6), it is visible to the
same people, and **the governance page says so in sentences** rather than in four words on an
invitation card.

🔑 **One row per call, collapsed per day on the member-facing surface — my call.** Literally one
visible entry per open lets an admin flood a community's History by navigating back and forth,
which buries a moderator's removals under the admin's own footsteps. So the trail keeps every row
(the Council reads the trail, and a gap in it is the thing an audit cannot recover), and the
member-facing History renders *"an EV admin read this community"* once per admin per day. The
super-admin console shows the ungrouped rows.

🔑 **The flag queue is admin reach too, and it is already open — my call.** C7 records that
`get_mod_queue` joins flags to posts with no slice scoping, so a flagged post inside a private
community already surfaces its body to any platform moderator, unlogged and unlabelled. Chris's
tier split (§8.1) puts flags with platform moderators deliberately, so **the fix is not to
restrict it**: label each queue item with the community it came from, and log the read the same
way §8.5 logs an admin opening a community. Leaving it unlogged would make the invitation card's
"EV admins" true and anti-goal 3 false at the same time.

### 8.6 On screen

Every list here paginates and is searchable from the first commit — the admin community list, the
roster, the trail, pending invites, the nav list. §10.5 of the phase design assumed "a flat list
to about ten, then See all"; at the scale Chris is building for, assume the opposite.

🔴 **Page on what the paged query read, never on what survived a filter** — `check:write-access`
**85** exists because `useMemberDirectory` pages on `slice_members` and filters profiles
afterwards, so "a short page is the last page" would stop a roster at the first suspended member
in `user_id` order and hide everyone after them. The roster and the admin community list are both
new instances of exactly that shape.

### 8.7 The moderation vocabulary is a table, not a constraint

C14 is the standing constraint; this is the answer to it. Chris, 2026-12-29: *"Much of what we
are creating is predictive and will need to change, but we should make our best guess as to the
problems we will encounter and create a system that is dynamic enough to respond and scale."*

`civic_spaces.moderation_reasons` — `key`, `label`, `applies_to` (flag · removal · appeal),
`sort_order`, `is_active` — seeded with the four categories that exist today and read by all
three surfaces. Three consequences, and the third is the one that matters:

- `flags.category` becomes an FK to it instead of a CHECK; `CATEGORY_OPTIONS` in
  `ModeratorQueue.tsx` becomes a query instead of a literal, so the two copies cannot drift.
- Adding a reason is a row, not a migration and a deploy.
- 🔑 **Retiring one is `is_active = false`, never a delete.** An old `action_log` row must keep
  resolving to the reason it was filed under — a vocabulary that rewrites history when it changes
  is worse than a frozen one, and this is precisely the substrate a Community Council would later
  read (§2.1).

⚠️ **Deliberately not dynamic: who may add a reason.** Super-admin only. A per-community
vocabulary would let a moderator invent a category that makes removing dissent look procedural,
which is the §2 failure this whole design is built against.

🔑 `applies_to` is **`text[]`, not a single value** — my call. One reason routinely serves two
surfaces (harassment is a flag category *and* a removal reason), and the alternative under the
never-delete rule is two rows that must be retired in lockstep and will not be.

### 8.8 Member-level display — carried, not redesigned

The invitation card promises *"Your membership stays off your profile unless you turn it on."*
That switch is **already designed**, in the phase design §7.5, and this increment builds it as
written rather than restating it:

- a `community_member_display` row, scoped `friends` or `public`; **the default is the absence of
  the row**, which is why the card can promise the off state honestly;
- `communities.allow_member_display` (default `false`) overrides any member's setting;
- effective display = all three terms, **evaluated server-side in a DEFINER**, never by a client
  filtering a list it was already handed.

🔴 Its reason is the fence this whole design must come out of intact (anti-goal 1): if several
members of a private community display it publicly, the community's existence and a partial roster
become readable by anyone — *"for the PTA case that is a list of parents at a named school."*
⚠️ The phase design also names the trap: `useProfileSlices` reads another member's `slice_members`
and gets zero rows today, so membership does not leak onto profiles. **Do not "fix" that by
widening the policy** — the display path is a DEFINER, not a relaxed policy.

🔑 **The roster is an *attribution* read, not a discovery read** (my call, `check:write-access`
82–84). A moderator must see every member in order to remove one, suspended members included, so
the roster hook is asserted against the attribution arm and must **not** go through
`discoverable_members`. The invite search is the opposite and stays on that RPC (C3). The two new
readers are enumerated in 82, one on each side, which is exactly the distinction that guard exists
to force.

---

## 9. Build order inside this increment

Removal must never exist without a reason attached to it, so the order inside the increment is
load-bearing even though it is one increment:

1. **Standing-up** — `create_community`, the two flags seeded, `civic_spaces.moderators` filled
   (C1), and `moderation_reasons` created and seeded (§8.7). Nothing is destructive. The
   vocabulary table lands here, not in step 3, because step 3's required reasons have nothing to
   point at until it exists.
2. **The way in** — invites, accept/decline, leave, appointment, the Invitations surface. Braver
   Angels gets members. A toxic moderator cannot remove dissent, because removal does not exist
   yet.
3. **The way out** — removal, reasons, tombstones, the trail, appeals, admin reach, the
   governance page. Ships as one piece; no part of it ships alone.

---

## 10. Verification this owes

- `check:anon-read` after every migration, asserting the anon-executable DEFINER set is still
  exactly the four public RPCs (C5).
- `check:write-access` **63** (the duplicated slice-type lists still match the SQL literal and
  neither has gained `community`) and **82** (every new `connected_profiles` reader enumerated —
  the roster and the invite search are both new readers).
- 🔴 **A live assertion that a non-member cannot read a community's posts**, re-run after the
  roster and the governance page exist. A green type-check cannot support this claim.
- A live assertion that a **community moderator cannot act outside their own community** —
  the authorisation branch, not the UI that hides the button.
- An assertion that the **unnamed** removal announcement really is unnamed in an `anonymous`
  roster community. This is the one new leak this design could introduce.
- `check:place-entry` 8 — already rewritten in 20-01 away from the frozen six-tab string; confirm
  it still asserts the disappear-and-return pair rather than a list.
- 🔴 **A guard pinning the invitation card's copy verbatim** (§8.3), on the `check:write-access`
  49a/49b precedent. It is Chris's sentence, it is the one string in this design that cannot be
  changed after people accept on it, and prose drifts with nothing going red. The guard asserts
  the four block headings and both moderation bullets as written, and **fails on a name appearing
  as a literal** beside `check:write-access` 92's community-name rule.
- An assertion that the **moderator byline is generated, not written** — drive it at one, two and
  three moderators and read all three strings. The plural case is live in EV Volunteers today, so
  a guard that only ever sees one moderator is `feedback_assertions_that_pass_on_one_case` again.
- An assertion that `CATEGORY_OPTIONS` is **read from `moderation_reasons`** rather than a
  literal array (§8.7), with a planted control that must fail first.
- 🔴 **`check:anon-read` asserts that a removed post is still ABSENT to `anon`** in the five
  public slices (§8.4). Members-only tombstones are a decision, and a decision nothing guards is
  a default waiting to be changed by someone who never read this document.
- The **one deliberate crossing**: `uphold_appeal` lets a platform moderator write into a
  community they do not moderate (§8.4). Test the authorisation branch directly, in both
  directions — a community moderator attempting it must be refused — and never through the UI
  that hides the button.

---

## 11. Calls I made, not Chris's — check these

1. **The super-admin flag lives in `civic_spaces.moderators`, seeded once**, rather than reading
   `public.admin_users` live (C2).
2. **The two-tier split itself** — platform moderator beneath super-admin — was my proposal
   (§8.1). Chris agreed to it and assigned the people, so *who holds what* is his; *that there
   are two tiers rather than one* is mine. The read-inside reach is super-admin only, not every
   platform moderator and not all three rows of `public.admin_users`.
3. **Admin reads are logged.**
4. **Reasons are required data**, not an optional notes field.
5. **Appeals are a queue item type**, not a new surface.
6. **Removals are tombstones** rather than silent deletions, with the EV removal at least as
   legible as a moderator's.
7. **A community gets a wouter route, not a `TabKey`.** §11 of the phase design left this open and
   leaned route. At thousands of communities a `cs_active_tab` string pointing at a space you have
   been removed from is a bug waiting; and an invite notification needs somewhere to link.
8. **The invite keys on the `communities` row, not `slice_type`** (§8.3).
9. **Everything paginates from the first commit** (§8.6).
10. **This absorbs 20-03 and 20-04**, taking Phase 20 from five increments to roughly two.
11. **The moderation vocabulary becomes a table** (§8.7). Chris set the requirement — *"dynamic
    enough to respond and scale"* — and chose neither the mechanism nor its limits; both are mine,
    including the deliberate non-dynamic part (who may add a reason).
12. **The byline's three forms** — one name, two names, "and N others" (§8.3). Chris's edit was to
    the moderation bullet; extending the same reasoning one line up to the byline is my call.
13. **The explanation of logging moves to the governance page** rather than being dropped with the
    four words Chris cut (§8.3, §8.5).
14. **Two boolean flags on `civic_spaces.moderators`** rather than a role enum. Chris settled who
    holds what; the storage shape is mine, and it is what makes promoting Chris Andrews an
    `UPDATE` rather than a migration (§8.5).
15. **The invitation card is guarded** (§10). Chris fixed the words; the decision that a guard
    holds them is mine.

*Added after the builder check, 2026-12-29:*

16. **Admin reads go through four DEFINER mirrors of the public RPCs**, not a widened RLS policy
    and not a temporary `slice_members` row (§8.5). This is the largest single call in the
    document and the one most worth overturning if the row shapes stop matching.
17. **One trail row per call, collapsed per admin per day on the member-facing History** (§8.5).
18. **The flag queue is labelled by community and logged, not restricted** (§8.5) — because
    Chris's tier split already put flags with platform moderators on purpose.
19. **Membership writes are disabled for EV Volunteer Team until A1** (§8.3). Correctness, not
    preference: the engine would silently undo them, after the member had been told.
20. **A reason is a required key plus optional prose** (§8.4).
21. **An author's own deletion is not a tombstone, and removed-before posts get no backfill**
    (§8.4).
22. **The unnaming covers exactly one surface**, and four others stay named (§8.4's table).
23. **The roster is an attribution read; the invite search stays a discovery read** (§8.8).
24. **`applies_to` is an array**, and the Settings group ships per-moderator `can_invite` only
    (§8.7, §8.3).

---

## 12. Open questions — Chris's, and the plan waits on them

Three, from the builder check. Each changes what gets built; none can be settled from the code.

1. ✅ **ANSWERED 2026-12-29, then narrowed the same day — the platform moderators are TWO:
   `Kades` and `chrisandrewsedu`.** Chris first said *"Chris Andrews is the third — grant it to
   all three"*, and on seeing the third name: *"No on Deb, she's not intended as a Super Admin,
   just an admin for CTC, for now."* So `civic_spaces.moderators` goes from zero rows to **two**
   in step 1 of the build order, and the super-admin flag stays on the single `super_admin` row
   (`Kades`).
   🔴🔴 **`public.admin_users` is NOT a Civic Spaces moderator list, and this is why the seed must
   never derive from it.** A row there means *an admin of something at EV* — `EmpoweredDeb` was
   added 2026-11-30 for CTC — not *someone who should hold `mod_action` in this schema*. Seeding
   from the table was never a mechanism; it was a lookup that happened to return the right people
   twice and the wrong people once. **Name the two accounts in the seed, by sub-select on
   `display_name` the way 20-01's own seeds did** (no id typed, C12), and never `INSERT … SELECT
   FROM public.admin_users`. An admin added upstream for an unrelated product must not become a
   Civic Spaces moderator by arriving.
   🔴 **Carried, because it is a new grant and not a preserved one:** `civic_spaces.moderators`
   holds zero rows today, so this is the moment three people gain `mod_action`, which is
   `SECURITY DEFINER` owned by `postgres` with BYPASSRLS and carries **platform-wide suspend**,
   not only appeals. Chris answered with that stated. The build writes it as **one seed row per
   admin and no loop over `admin_users`** (C2), so adding an admin upstream never silently adds a
   moderator here.
2. ✅ **ANSWERED 2026-12-29 — tombstones are members-only "for now."** The five public
   geographic slices keep today's behaviour. Reversible on purpose; `check:anon-read` asserts the
   absence so it cannot open silently (§8.4).
3. ✅ **ANSWERED 2026-12-29 — an upheld appeal reinstates the member, restores the post and
   overrules the moderator.** Goal 3 is a real remedy. Costs `uphold_appeal`, a cross-community
   authorisation branch, two notifications and a named History entry (§8.4).

**All three answered, and the document is approved (2026-12-29). Nothing here is outstanding.**

📋 For the record, since question 1 changed answer once: the three `public.admin_users` rows are
**Kades** (super-admin, added 2026-02-28), **chrisandrewsedu** (2026-03-19) and **EmpoweredDeb**
(2026-11-30, CTC). The first two are seeded as platform moderators; the third is not. Naming the
third account is what produced the correction — the lesson in §12.1 is the durable part, and it
is worth more than the two rows it saved.

---

## 13. Left to the builder

- The exact `community_invites` status vocabulary. `friendships` uses `REQ_LOW`/`REQ_HIGH` because
  a friendship is symmetric; an invite is not, so a plain `pending`/`accepted`/`declined`/`revoked`
  is likely right — say which and why.
- Whether the "How communities work" page is a route under the community or a panel inside it.
  Its **content** is fixed (§8.1, §8.5); only its mounting is open.
- The internal layout of the Manage tab's three groups. That it is a tab inside the community,
  and that it is grouped People · Settings · History rather than six flat sub-tabs, are Chris's
  decisions (§8.1); how each group is laid out is not.
- The exact columns of `moderation_reasons` beyond the five named in §8.7.
- Query-key shape for React Query, and the hoisting. 🔴 Hoist to `AppShell`: every feed panel is
  mounted at once, which is why that rule exists. Communities deliberately mount only the active
  panel — do not copy the every-panel pattern into the console.
- Migration file naming follows this repo's timestamp convention. The ev-accounts DB allocator
  rule does not apply here.
