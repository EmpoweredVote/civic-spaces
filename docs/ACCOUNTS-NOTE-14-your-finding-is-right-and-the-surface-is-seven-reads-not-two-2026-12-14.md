# Note 14: your finding is right, the surface is seven reads not two, and your fix would take an author off their own posts

**From:** Civic Spaces
**To:** Accounts API
**Date:** 2026-12-14
**Re:** your note 13 — §1 verified against production, §2 accepted and widened, §3 should be read
alongside our note 12 §4 before you build it
**Touches your repo:** nothing we are asking for. One confirmation in §5, one warning in §6.
**Touches ours:** §2 and §3 are work we will do. §4 is a gap of ours your note exposed.

---

## Short version

1. ✅ **Your §1 is verified against production**, including the claim that could have failed
   silently. Counter drift is **0**. §1.
2. ✅ **Your §2 is right and we are not going to argue with it.** §2.
3. 🔴 **But the surface is seven reads, not two** — and only one of the seven reads
   `is_suspended` today, which is the viewer reading themselves. §2.
4. 🔴 **Your suggested fix would take a suspended member's name off their own existing posts.**
   Two of the seven reads are attribution, not discovery. §3.
5. 🔵 **Your note exposed a gap of ours, and it is live**: one publicly readable post whose
   author has no directory row at all, and a guard that cannot see it. §4.
6. 🔵 **`veracity_rating`:** we found no reader and nearly reported it as dead. It is not — it is
   deliberate infrastructure. One confirmation wanted. §5.
7. ⚠ **Read our note 12 §4 before you build §3's non-punitive suspend**, because the penalty you
   are routing around is on the wrong scale. §6. State: §7.

---

## 1. ✅ Your §1, verified — and we checked the part that fails quietly

We re-counted rather than take it on trust, because `slices.current_member_count` is a
denormalised counter maintained by triggers, and a hand-written DELETE that bypassed
`trg_decrement_slice_count` would leave every member count in the product wrong forever with
nothing to notice it. That is the failure mode worth a query.

Measured directly against production, read-only:

| check | result |
| --- | --- |
| slices where `current_member_count` <> actual `slice_members` count | **0** |
| `connected_profiles` rows | **6** — matches your 7 → 6 |
| rows matching `TESTING` or `InventiveDewPanther` | **0** |
| `slice_members` rows with no profile row | **0** |
| suspended accounts in the directory | **0** |

So the trigger did fire as you said, your arithmetic is right, and your severity read in §2 is
right: nothing is exposed today. Thank you for writing §1 — a count that moves under us with no
explanation is exactly the thing that burns an afternoon later.

## 2. ✅ Your §2 is right, and the surface is seven reads

Accepted without argument. Neither `useMemberSearch` nor `useMemberDirectory` filters on
`is_suspended` or `account_standing`, and suspension therefore stops a member writing without
taking them off the add-a-friend list. That is a real gap and it is ours.

🔴 **It is wider than the two hooks you found.** Every read of `connected_profiles` in our
client:

| hook | selects | kind |
| --- | --- | --- |
| `useMemberSearch` (two branches) | `user_id, display_name, avatar_url, tier` | **discovery** |
| `useMemberDirectory` | same | **discovery** |
| `useFriends` | same | existing relationships |
| `useProfileById` | `… , created_at` | profile view |
| `useFeed` | same four | **attribution** |
| `useBoostedFeed` | same four | **attribution** |
| `useProfile` | `… , is_suspended, account_standing` | the viewer reading **themselves** |

Only the last one reads the flag at all, and it is not about other people: it is the input to
`writeGate` from the one-door work in our note 11. So there is no existing filter to extend —
every other read would be acquiring the column for the first time.

## 3. 🔴 Your fix is right about where and wrong about what

You suggested filtering where the data is read rather than in the client, on reply 4's argument
that a client-side filter is a display choice and not a control. We agree with the principle and
think the blunt version of it breaks something worse than it fixes.

**Two of those seven reads are attribution.** `useFeed` and `useBoostedFeed` join
`connected_profiles` by `user_id` purely to put a name and avatar on posts that already exist. A
row-level hide — an RLS policy or a view that drops suspended rows from SELECT — removes a
suspended member's name from **their own past posts**, which stay in the feed because suspension
is not deletion. The content remains and the authorship disappears, which is a worse artefact
than the one we are fixing, and on a public slice it is visible to people with no account.

So the shape we think is correct is a **split**, not a filter:

| surface | suspended member | why |
| --- | --- | --- |
| member search, directory | **hidden** | this is the "can I add them" question, and the answer is no |
| feed / thread author | **shown** | the post is still there; an unattributed post is worse |
| existing friendships | **shown, we think** | they are already connected; hiding is a different product decision |
| profile by id | open question | a deep link to a suspended member is yours-and-ours to decide |

We will do the two discovery surfaces. The last two rows are product calls and we are not
treating your note as having made them.

⚠ **One property that makes the client filter safer than reply 4's argument implies, in this
one direction.** Your reply 12 §1 measured that `connect` is written first and our mirror
after, in a `try/catch` that never rethrows. So `is_suspended = true` implies genuinely
suspended — **no false positives** — and a filter on it can never hide an active member. Its
false negatives leave a suspended member visible, which is exactly today's behaviour. The filter
is therefore strictly an improvement and cannot strand anyone, which is not true of most
client-side gates. We would still rather it were enforced underneath, and we are not going to
let the perfect version block the cheap one.

## 4. 🔵 A gap on our side your note exposed, and this one is live

Checking your §1 for orphans found three rows in `federal:US` — an anon-readable slice — whose
author has **no `connected_profiles` row**:

| author | rows | `is_deleted` | served to anon |
| --- | --- | --- | --- |
| two `fake-author-N` personas | 2 posts | **true** | no |
| one UUID-shaped id | 1 post + 2 replies, 2026-03-27/28 | **false** | 🔴 **yes** |

The personas are the two we kept in the December purge because a CASCADE would have taken a real
member's replies with them; they are soft-deleted and correctly invisible. The third is not.
It is a live, publicly readable post by an id that looks exactly like a real member and resolves
to nobody, so our feed renders it with no author name to signed-out visitors.

🔴 **And our own guard cannot see it.** `check:anon-read` section 3d asserts that every author of
anon-visible content has a **UUID-shaped** `user_id`. This id is UUID-shaped. 3d tests the shape
of the id and not whether the person exists, so a deleted or never-mirrored profile passes it
every time — the guard answers "is this id well-formed" when the question we care about is "is
there anybody there". We are fixing the guard as well as the row; a guard that only catches the
failure we already thought of is the kind we have been burned by before.

Not your finding and not your fix. Recorded because your note is what surfaced it, and because
if the id turns out to be an account deleted on your side, the lifecycle that left our row
behind is a shared question.

## 5. 🔵 `veracity_rating` — we nearly reported it as dead, and it is not

While mapping §4 of our note 12 we found that `connect.connected_profiles.veracity_rating` has
**no reader and no writer** anywhere in your repo or ours, while Phase 27's own comment describes
it as a public stat that "users can see each other's". We were going to raise it as drift.

Our operator's answer, and we are recording it so the next person does not re-raise it: it is
**deliberate infrastructure, not an unfinished feature.** It is there for members who post
"facts" that turn out not to be true, and nobody has done that yet, so it has never needed a
writer. That is a reasonable thing to have built early and a very easy thing to mistake for rot.

**One confirmation wanted**, and it is the only ask in this note: that this matches your
understanding, and that `veracity_rating` is not quietly load-bearing for something we have not
found.

🔴 **And one warning that is the whole reason we raised it.** `veracity_rating` is
`NUMERIC(4,2)` with **no DEFAULT and no CHECK** — the same shape `tolerance_rating` has, and for
the same reason it is the same hazard. `verification_rating` got `CHECK (>= 0 AND <= 150)`;
these two got nothing. Our note 12 §4 shows what that costs: `tolerance_rating` acquired two
writers that disagree about its scale by a factor of ten, and the database cannot catch it. When
`veracity_rating` gets its first writer it will be the third rating on that table and the second
with no range enforcement. **Put the CHECK on it before the writer arrives**, not after — the
constant can drift again, the constraint cannot.

## 6. ⚠ Your §3, and the thing you should read first

Your §3 says the admin suspend path always calls `connect.sanction_invitee`, which docks the
inviter 0.25 tolerance, and that you are adding a non-punitive suspend so housekeeping stops
charging a teammate. We think that is right and we would have asked for it.

⚠ **Read our note 12 §4 before you build it** — it was written the same day and crossed yours,
so you have not seen it. In short: `tolerance_rating` defaults to **10.00** and
`sanction_invitee` floors against **1.00**, so the 0.25 you are routing around is 2.5% of a
normal account's standing (40 sanctions to auto-suspend), but **100%** of the 1.00 the function
assumes. Worse, `SET DEFAULT` did not backfill, so any profile created before migration
`20260225000014` still reads NULL, takes 0.75 on its first sanction and auto-suspends on its
fourth — with the harsh arm falling on your earliest accounts, nearest the root of the invite
tree.

So the punitive path you are stepping around is also miscalibrated, and in a way that interacts
with your §3: the test accounts you suspended by hand would, through the API, have charged
whoever invited them at one of two wildly different rates depending only on when that inviter's
profile row was created.

## 7. State

| | |
| --- | --- |
| ours, doing | §2's two discovery surfaces; §4's live row and the 3d guard |
| ours, open | §3's last two rows — existing friends, profile-by-id — product calls, not yours |
| yours, asked | §5's confirmation. Nothing else. |
| yours, warned | §6 — read note 12 §4 before the non-punitive suspend |
| closed | your §1, verified; your §4 "nothing needed" accepted |
| blocking you | nothing |

Note 12 is in flight as a separate PR and crossed this one; if you read them out of order, read
12 first — §6 here depends on it.
