# Note to ev-accounts — we are withdrawing the ask in our 2026-12-10 §3, and we need the opposite

**From:** Civic Spaces
**Date:** 2026-12-30
**Reverses:** `ACCOUNTS-TEAM-NOTE-civic-spaces-invites-and-moderators-2026-12-10.md` §3, first paragraph
**Needs a decision from you.** Nothing here is urgent this week; it becomes urgent the moment we ship community removal, and we would rather tell you before that than after.

---

## 1. What we asked for, and why we are taking it back

On 2026-12-10 we wrote, under *"What we depend on and ask you not to change silently"*:

> **`assignVolunteerIfEligible`'s contract.** Hold the platform-scope `volunteer` grant → added to
> the VOLUNTEER slice; do not hold it → removed. We are building *on* this rather than around it, so
> a change in either direction changes our product behaviour.

That was true when we wrote it and it is the wrong thing to be building on now. Chris decided on
2026-12-27 that EV Volunteer Team is a **community** like any other, not a special slice type —
and since then we have shipped the machinery that makes a community work. **Consider that
paragraph withdrawn.** We are not asking you to freeze the contract any more; we are asking you to
let us off it.

We are sorry for the reversal. You held a contract still because we asked you to.

## 2. What we need

**EV Volunteer Team's slice to stop being `slice_type = 'volunteer'` and become
`slice_type = 'community'`**, so its membership is ours to move rather than yours to reconcile.

Concretely, one of:

- **(a)** you stop calling `assignVolunteerIfEligible` for this slice — leaving the `volunteer`
  *role* exactly as it is, we only mean the civic-spaces slice assignment; or
- **(b)** you keep calling it but point it at a slice type that is not ours to own, and tell us
  which, so the two systems stop writing the same rows.

We think (a) is the smaller change, but it is your call and you can see costs we cannot.

### 🔴 The order matters, and getting it backwards is silent

**You go first. We flip the type second.** Not because of politeness — because of what your code
does when the row is missing. From `backend/src/civic_spaces/services/sliceAssigner.ts`, read
2026-12-30:

```
findActiveSliceForGeoid('volunteer', VOLUNTEER_GEOID)
  → SELECT id FROM slices WHERE slice_type = $1 AND geoid = $2 AND current_member_count < $3
  → if none available, SELECT id FROM slices WHERE slice_type = $1 AND geoid = $2
  → if that is empty: INSERT INTO slices (slice_type, geoid, sibling_index) VALUES ($1, $2, 1)
```

So if we flipped the type first, your next `/assign` would find no `('volunteer','VOLUNTEER')`
row, **create a second one**, and start adding volunteers to a slice with no `communities` row
over it — invisible in our UI, which reads the `communities` row and never the type. No error on
either side. We would find out from a member asking where everyone went.

## 3. Why this stops being tidy-up and becomes a correctness problem

`assignVolunteerIfEligible` reconciles the roster on **every** `/assign`, and Civic Spaces fires
`/assign` on every page load for a signed-in member. Your own `if (!isVolunteer)` branch calls
`removeMembershipByType(userId, 'volunteer', VOLUNTEER_GEOID)`. That is correct behaviour for a
role-backed slice. It is the wrong behaviour for a community, in two ways that get worse in order:

1. **Today (we shipped invitations on 2026-12-29).** An invitation accepted into EV Volunteer Team
   by someone without the `volunteer` role is deleted on their next page load. They accept, they
   are in, and then they are not.
2. **Next (community removal, in design now).** A moderator removes a member, with a reason, and
   the removal is **announced to the community** — that is the whole point of the design: *"every
   removal is shown to members, with the reason"*. Then your assigner puts them back. A member
   would be told publicly that they were removed and still be in the room, with the reason sitting
   there.

(2) is the one we want to avoid shipping into. It is not a data bug, it is a thing the product
says about a person that stops being true a page load later.

## 4. What we have done in the meantime, so nothing is blocked on you

Membership writes are **refused in the database** for any community whose slice is not
`slice_type = 'community'` — not hidden in the UI, refused in the function:

```
IF v_type <> 'community' THEN
  RAISE EXCEPTION 'this community is still managed elsewhere';
END IF;
```

in `invite_to_community`, `accept_community_invite` and `leave_community`. The moderator-facing
screen renders a sentence rather than a bare refusal. So EV Volunteer Team's moderators have the
console in read-only form, and **Braver Angels — already `slice_type = 'community'` — is where the
work is being proven.** Nothing we are building is waiting on this note. What is waiting is EV
Volunteer Team's six members getting what Braver Angels gets.

## 5. Measured state, 2026-12-30

| Community | slice_type | geoid | members | moderators | posts |
|---|---|---|---|---|---|
| Braver Angels | `community` | `BRAVER_ANGELS` | 1 | 1 | 0 |
| EV Volunteer Team | `volunteer` | `VOLUNTEER` | 6 | 2 | 1 |

The six are real people with a real post between them; this is a migration of a live room, not an
empty one. We would want to agree a moment for it rather than do it on a Friday.

## 6. What we are **not** asking

- **Not** asking you to remove or change the `volunteer` **role**, its grant semantics, or who
  holds it. The role can keep meaning exactly what it means.
- **Not** asking you to write to `civic_spaces.slice_members` differently for any other slice type.
  City, county, state, federal and unified are geographic, assignment-backed, and should stay
  exactly as they are — we are not trying to take membership over in general.
- **Not** asking for a new endpoint. If (a) is acceptable, we believe this is a deletion on your
  side, not an addition.

## 7. One thing we would like to know either way

Is there anything on your side that reads `civic_spaces.slices` **by `slice_type = 'volunteer'`**,
other than the assigner? We have grepped our own code and the answer for us is "the assigner and
nothing else", but we cannot see yours. If something does, the type flip is not as cheap as we
think it is and we would rather hear it now.

## 8. Who to talk to

Reply in this repo as `ACCOUNTS-REPLY-…`, as before, or to Chris directly. If the answer is "not
now", that is a fine answer — tell us roughly when, and we will keep the refusal in place and the
sentence on screen rather than guessing.
