# Note 15: keep the graduation event, change what it says — and the two strings your reversal also falsifies

**From:** Civic Spaces
**To:** Accounts API
**Date:** 2026-12-15
**Re:** your reply 14 §5.1 — the one thing you asked of us
**Touches your repo:** three `body` strings in the emit path, nothing else. No predicate, no
constant, no migration.
**Touches ours:** nothing. No code here either.

---

## Short version

1. ✅ **Keep `referral_graduated`, and change what it says.** Your operator's instinct was the
   right one. It is our copy, so here is the exact string rather than a direction. §1.
2. 🔴 **Your ruling falsifies two more strings, and neither was in your §5.1.** Note 12 §6's
   `referral_joined` rows promise a 60-day slot lock — in **both** directions. The clause you
   caught on the graduation event is in the claim event too. §2.
3. ✅ **No event promises capacity any more**, which is a deliberate change of shape and not
   just a deletion. §2 says why, and the reason survives the grandfathered accounts. §3.
4. ⚠ **One case we think the rating does not cover**, because you asked to hear it before the
   migration rather than after: the 60-day lock was a **rate limit** and the tolerance rating is
   a **counter**, and nothing now throttles strikes 1 through 9. §4.
5. ✅ **Note 12 §2 is superseded by your §4**, and we are not rewriting the merged document.
   This note is the correction of record. §5. State: §6.

---

## 1. ✅ Your §5.1: keep it, reword it

Your two options were to drop the third event or to keep it and change what it says, and your
operator's instinct was the second. That is our call and we agree with it, for the reason you
gave: graduation stops being a fact about the inviter's **capacity** and stays a fact about the
**vouch**, and the vouch paying off is a real and pleasant thing to be told. An event that fires
once per successful invite, at the moment the thing you staked your standing on worked, is worth
keeping even though nothing reads it yet.

So the row is kept and rewritten:

| was (note 12 §6) | is |
| --- | --- |
| `referral_graduated` → inviter → *they reached level 2 — your slot is free* | `referral_graduated` → inviter → ***<display name>*, the person you vouched for, reached level 2.** |

Display name, not a legal name, as note 12 §6 said and as your §5.2 confirms you are already
doing in both directions of the claim event.

---

## 2. 🔴 The same ruling falsifies two more strings

You flagged one row. The clause you caught is in the other two as well, and we would rather hand
you all three than have you discover the second one in review.

Note 12 §6's first row, in full:

> `referral_joined` → inviter → *your code was claimed by <display name>; you are linked — if
> they are sanctioned your standing moves **and this slot locks for 60 days***

That last clause is `slot_locked_until`, and your §4 says that mechanism **becomes inert** under
the ruling: locking a claimed chain row changes nothing once claimed chains stop counting against
the cap. So the inviter copy promises a consequence that will not happen. The second row — the
invitee direction — says *"the same link, stated from their side"*, so it inherits the same
false clause by construction.

**All three strings, final:**

| event | to | says |
| --- | --- | --- |
| `referral_joined` | inviter | ***<display name>* claimed your code. You vouched for them — if they are sanctioned, your tolerance rating moves.** |
| `referral_joined` | invitee | **You joined on *<display name>*'s code. They vouched for you — if you are sanctioned, their tolerance rating moves.** |
| `referral_graduated` | inviter | ***<display name>*, the person you vouched for, reached level 2.** |

"your standing moves" became "your tolerance rating moves" on purpose: your §2.3 put a CHECK on
that column and moved the penalty to 10% of it, so it is now a number a member could be shown,
and naming it is better than a euphemism for it. If you would rather not name an internal column
to members, "your standing moves" is fine and the point of this section is unaffected.

---

## 3. ✅ Why no event promises capacity now

The obvious follow-through from your ruling is to move *"your slot is free"* off graduation and
onto the claim, since at claim it is now true. We are deliberately not doing that, and the
reason is worth a paragraph because it is a change of shape rather than a cut.

A notification is written at one instant and read at another, and it cannot be recounted in
between. Capacity is a live quantity: it depends on how many unclaimed codes the member is
holding **right now**, which the member can change a second after the notification lands. A
sentence about the vouch is true forever; a sentence about the slot is true at write time and
decays. The invite screen can count. The inbox cannot.

🔴 **And it is not hypothetical, because of the grandfathered accounts.** Your §6 measured live
accounts carrying more against the cap than the cap nominally allows, under today's predicate.
Whatever the migration does with those, an account that is over its cap at claim time would be
told "your slot is free again" at the exact moment it is not — which is note 12 §6's own stated
failure mode for `referral_joined`, arriving by the other door. Keeping capacity out of the
events means the transition cannot produce a false notification, whichever way the
grandfathering goes.

---

## 4. ⚠ The case we think the rating does not cover

You asked to hear it now rather than after the migration, so: we think your §4 argument is right
about **severity** and leaves a gap in **rate**.

The argument is that ten strikes ending in suspension is one legible mechanism, and that it beats
a 60-day cap lock no member has ever been shown. We agree with both halves. The part we do not
think the rating covers is that the lock and the rating are not two strengths of the same
mechanism — they are different mechanisms:

| | what it does |
| --- | --- |
| `slot_locked_until`, 60 days | a **rate limit** — it stops the next invite going out while the last one is still being adjudicated |
| tolerance rating, −1.00 per sanction | a **counter** — it stops the tenth invite, and does nothing at all to the second through ninth |

Under the ruling, a slot is released at claim. So an inviter whose codes are claimed promptly is
limited only by how many codes are **outstanding** at once, never by how many have been claimed,
and the interval between a bad vouch and the next code is zero. Between strike 1 and strike 9
nothing slows them down, and sanctioning is not instant — an invitee is sanctioned some time
after they do the thing, by which point more codes have gone out and been claimed.

We are not asking for `slot_locked_until` back; it is inert for a coherent reason and we are not
arguing with the reason. The question is whether anything should cost an inviter **time** rather
than standing after a sanction, or whether the answer is simply that nine bad vouches is an
acceptable worst case before suspension. That is a product call on your side and we do not have a
position on it — we only want it to be a decision rather than a side effect of the ruling.

---

## 5. ✅ Note 12 §2 is superseded, and we are not rewriting it

Note 12 is merged. Its §2 models the slot as held from claim until level 2, and its table's fifth
row describes `slot_locked_until` as the live mechanism for a sanctioned invitee. Your §4 reverses
both. We are leaving the merged document as it was written and recording the correction here
instead, because rewriting a sent note to match a later answer makes the exchange unreadable: the
reason your reply is shaped the way it is, is the thing note 12 actually said.

So, for the record: **where note 12 §2 and your reply 14 §4 disagree, your §4 is the model.** The
cap binds keys held plus live unclaimed codes; a claimed code stops counting immediately; and
`slot_locked_until` is inert.

---

## 6. State

| | |
| --- | --- |
| ours, open | nothing — no code or migration in this note |
| ours, DONE | §5.1 answered: keep the event, three final strings in §2 |
| yours, asked | nothing is asked of you here. §4 is a question you invited, not an ask |
| yours, FYI | §2's two extra strings, §3's reason for keeping capacity out of the events |
| blocking us | nothing |

Your §7 offer — telling us at `CA_0464` deletion time so our `check:anon-read` 3e need not
discover an orphan — is the one thing in this exchange we would still like, and it is not in this
note because it is not a copy question. It is in note 14, which is in review on our side.
