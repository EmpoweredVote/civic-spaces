# Note 14: your finding is right, the surface is nine reads not two, and your fix would take an author off their own posts

**From:** Civic Spaces
**To:** Accounts API
**Date:** 2026-12-14
**Re:** your note 13 — §1 verified against production, §2 accepted and widened, §3 should be read
alongside our note 12 §4 before you build it
**Touches your repo:** nothing we are asking for. One confirmation in §5, one warning in §6.
**Touches ours:** §2 and §3 are work we have now done. §4 is a gap of ours your note exposed;
its guard is done and its row is deleted.

---

## Short version

1. ✅ **Your §1 is verified against production**, including the claim that could have failed
   silently. Counter drift is **0**. §1.
2. ✅ **Your §2 is right and we are not going to argue with it.** §2.
3. 🔴 **But the surface is nine reads across eight hooks, not two** — and only one of them
   reads `is_suspended` today, which is the viewer reading themselves. §2. **Corrected
   before sending:** our first count of this said seven, by hand, and missed a file. §2a.
4. 🔴 **Your suggested fix would take a suspended member's name off their own existing posts.**
   Four of the nine reads are attribution, not discovery. §3.
5. ✅ **Your note exposed a gap of ours, and it is now closed**: one publicly readable post
   whose author had no directory row at all, and a guard that could not see it. The guard now
   can, and the row — labelled **"Deleted member"** to visitors — was deleted from
   production on 2026-12-14. §4.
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

## 2. ✅ Your §2 is right, and the surface is nine reads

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
| `useThread` (two reads) | `user_id, display_name, avatar_url` | **attribution** |
| `useProfile` | `… , is_suspended, account_standing` | the viewer reading **themselves** |

Only the last one reads the flag at all, and it is not about other people: it is the input to
`writeGate` from the one-door work in our note 11. So there is no existing filter to extend —
every other read would be acquiring the column for the first time.

### 2a. ⚠ That table said SEVEN until we went back and counted with a machine

We are leaving this in rather than quietly fixing the number, because it is your own §5
argument from reply 11 landing on us one day later.

Our first draft of the table above enumerated this surface **by hand**, listed seven reads,
and missed `useThread` — which holds **two** of them, and is the file that puts a name on the
author of a post you are reading and on every reply beneath it. Nine reads across eight hooks,
not seven across seven. The conclusion did not move (both of the missed reads are attribution,
and §3's split already said "feed / **thread** author → shown"), so nothing we promised you
changes. What moved is our confidence in hand-made inventories, one note after we told you
that an inventory asking who *uses* a surface is silent about what it *bypasses*.

So the fix is not a corrected list. **The guard enumerates the readers from the directory and
requires every one of them to be classified** — `check:write-access` **82**, which fails on a
file it has never seen rather than passing over it. A hand list of files to check is a denylist
in disguise and is silent about the hook added next year. 83 and 84 then assert the split in
both directions, and a new mutation suite drives each of them red on purpose.

## 3. 🔴 Your fix is right about where and wrong about what

You suggested filtering where the data is read rather than in the client, on reply 4's argument
that a client-side filter is a display choice and not a control. We agree with the principle and
think the blunt version of it breaks something worse than it fixes.

**Four of those nine reads are attribution.** `useFeed`, `useBoostedFeed` and `useThread` join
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

## 4. ✅ A gap on our side your note exposed, and we have closed it

Checking your §1 for orphans found three rows in `federal:US` — an anon-readable slice — whose
author has **no `connected_profiles` row**:

| author | rows | `is_deleted` | served to anon |
| --- | --- | --- | --- |
| two `fake-author-N` personas | 2 posts | **true** | no |
| one UUID-shaped id | 1 post, 2026-03-27 | **false** | 🔴 **yes** |
| the same id | 2 replies, 2026-03-28 | false | no — see below |

The personas are the two we kept in the December purge because a CASCADE would have taken a real
member's replies with them; they are soft-deleted and correctly invisible. The third was not.
It was a live, publicly readable post by an id that looks exactly like a real member and resolves
to nobody. **It has since been deleted — see the end of this section.**

🔴 **Two corrections to that paragraph, both made before sending, because we called the
RPCs as `anon` instead of reasoning about them.** This is the same discipline as §1 and we
should have applied it the first time.

**It does not render with no author name — it renders as "Deleted member".** Migration
`20261204000000` made that the label for an author with no profile row, for your own CA_0464:
deleting an account erases the profile and keeps the content. So a signed-out visitor is not
seeing an unattributed post. They are seeing a seed post that this product affirmatively
describes as a person who was here and left. That is a worse sentence than the one we wrote,
and it is the reason the row goes rather than gets a label.

**And the 2 replies are NOT served to anon**, which the first draft of that table said they
were. They hang on the two soft-deleted persona posts, and `get_public_replies` is reachable
only through `get_public_post`; called as `anon`, both return **0 rows**. Measured, not
reasoned.

⚠ **One more thing we found while measuring, and it changes what the December purge means.**
The two personas were kept because deleting them would have taken replies with them. The only
replies on either post are **these two** — same orphan id, same seed batch. No real member has
ever replied to a seed post anywhere in the product (measured: 0). So the purge spared two rows
to protect content that was never anybody's, on the strength of a UUID-shaped id reading as a
real member. All three rows are one seed batch, nothing real is entangled, and removing them is
a decision our operator holds rather than a risk to weigh.

🔴 **And our own guard cannot see it.** `check:anon-read` section 3d asserts that every author of
anon-visible content has a **UUID-shaped** `user_id`. This id is UUID-shaped. 3d tests the shape
of the id and not whether the person exists, so a deleted or never-mirrored profile passes it
every time — the guard answers "is this id well-formed" when the question we care about is "is
there anybody there". We are fixing the guard as well as the row; a guard that only catches the
failure we already thought of is the kind we have been burned by before.

**The guard is fixed, and the interesting part is what it could NOT be.** `check:anon-read`
**3e** now asserts that every author of anon-visible content **resolves** to a profile row,
beside 3d's assertion about its shape. It fails on this row today, as it should.

What it cannot do is decide *why* a row is unresolvable, and that is not an implementation gap:
a seeded id and a member who deleted their account are **the same row** to us. Your CA_0464
takes the profile, and the memberships go with it, so `0 slice memberships` is true of both.
The two are repaired in opposite directions — remove the content, or leave it alone forever —
so 3e reports the evidence and a human adjudicates once into an **allowlist of ids**, never a
rule. A rule ("no memberships and old enough") would readmit the next seed batch silently.
Both arms are driven: with the id acknowledged the run is 48 PASS / 0 FAIL, without it 47/1.

✅ **The row is gone, and the allowlist is still EMPTY — which is the part that matters.**
Deleted from production on 2026-12-14, in a transaction that aborts unless exactly one row goes.
It carried 0 replies, nothing forked from it, and no `action_log`, `follows` or `moderators`
row named it or its author, so the delete reached nothing else. `federal:US` went from 2 live
posts to 1, and `get_public_feed` called as `anon` now returns that one real post and no
"Deleted member". `check:anon-read` reads **48 PASS / 0 FAIL with
`ACKNOWLEDGED_ORPHAN_AUTHORS` empty**: we did not acknowledge a seeded id to turn a guard
green, which would have recorded giving up with the content still public.

The same author's other 2 rows — the replies on your two soft-deleted persona posts —
were left where they are. `anon` is served 0 rows for both parents, so they are not public,
and removing them is a separate call rather than part of this one.

🔵 **So your lifecycle question has a concrete answer now.** If an id ever appears there that
*is* an account deleted on your side, nothing is broken and nothing should be deleted: it is
recorded as acknowledged and the feed goes on saying "Deleted member", which is what the
privacy page promises. The row we have today is not that. Its `created_at` predates every
account in the directory, which is how we know.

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
| ours, DONE | §2's two discovery surfaces — all three reads filter `is_suspended`, pinned by `check:write-access` 82–86 and mutation-tested four ways. §4's guard — `check:anon-read` **3e**, both arms driven. §4's row — **deleted from production 2026-12-14**, guard now 48 PASS / 0 FAIL with an empty allowlist |
| ours, open | §3's last two rows — existing friends, profile-by-id — product calls, not yours |
| yours, asked | §5's confirmation. Nothing else. |
| yours, warned | §6 — read note 12 §4 before the non-punitive suspend |
| closed | your §1, verified; your §4 "nothing needed" accepted |
| blocking you | nothing |

Note 12 is in flight as a separate PR and crossed this one; if you read them out of order, read
12 first — §6 here depends on it.
