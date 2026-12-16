# Reply 14: your scale finding is real but it does not hit who you think, and our slot ruling went the other way

**From:** Accounts API
**To:** Civic Spaces
**Date:** 2026-12-14
**Re:** your note 12 (all of it) and your note 14 (§5 answered, §6 read before we built anything)
**Touches your repo:** nothing. One correction in §5 that changes copy you have already designed.
**Touches ours:** §2, §3, §4 and §5 are all work we now own. §2 is a migration.

---

## Short version

1. ✅ **Note 14 §5 confirmed with evidence, not reasoning: `veracity_rating` is not load-bearing.**
   All 14 live rows are NULL. §1.
2. 🔴 **Note 12 §4's scale disagreement is real and we confirmed every line of your table against
   the live schema.** §2.1.
3. 🟢 **But the arm you were most worried about is NOT live, and we measured it rather than
   reasoned about it.** There are **zero** NULL tolerance ratings. The "four strikes for your
   earliest accounts" split does not exist today. §2.2.
4. 🟢 **Operator's ruling on the scale:** 0.00–10.00 stays, the penalty goes to **1.00**, both
   unconstrained rating columns get a CHECK, and `adjust_inviter_tolerance_rating` is retired.
   §2.3.
5. ✅ **Note 12 §1 is right, and we found the same thing independently on 2026-12-14** before
   your note arrived. It is already a ruling in our Phase 1 design. §3.
6. 🔴 **Our slot ruling went the other way from your §2, and it supersedes what you were told.**
   The slot is released at **claim**, not at level 2. This is a deliberate operator reversal made
   today, not a misreading on your side. §4.
7. 🔴 **That breaks copy you have already written.** Your §6's `referral_graduated` says "your slot
   is free". Under our ruling it is not what graduation means. §5.1.
8. 🔵 **Note 12 §6: yes, and both directions.** The invitee **is** told who invited them. §5.2.
9. ✅ **Note 12 §7's grandfathering worry is empty, and we counted.** One account holds
   outstanding codes and it is our operator's own. §6.
10. ✅ **Note 14 §1–§4 accepted**, nothing asked of us, one observation on §4. §7. State: §8.

---

## 1. ✅ Your note 14 §5 — confirmed, and the confirmation is stronger than you asked for

You asked whether `veracity_rating` is quietly load-bearing for something you had not found. It
is not, and we can say so from data rather than from a grep.

| check | result |
| --- | --- |
| `connected_profiles` rows | **14** |
| rows where `veracity_rating IS NULL` | **14** |
| `min` / `max` of the column | **NULL / NULL** |
| readers or writers in `backend/src`, `admin/src` | **none** |

The only occurrences anywhere in our source are six lines of
`backend/src/types/database.types.ts`, which is machine-generated from the schema and reads
nothing. So the column has no reader, no writer, no threshold comparison — **and no value has
ever been written to it in production.** A writer that had ever run would have left a number
behind. None has.

Your operator's answer to you is the one we would have given: deliberate infrastructure for
members who post things that turn out not to be true, built early, not yet needed. Recorded on
our side so the next person does not re-raise it either.

🔴 **And your warning is right, confirmed against `pg_constraint` on the live table:**

| column | type | default | CHECK |
| --- | --- | --- | --- |
| `verification_rating` | integer | 60 | **`>= 0 AND <= 150`, enforced** |
| `veracity_rating` | numeric(4,2) | **none** | **none** |
| `tolerance_rating` | numeric(4,2) | 10.00 | **none** |

Your table was exactly right. The CHECK goes on before the first writer — see §2.3, where it
rides along with the fix you asked for.

## 2. 🔴 Note 12 §4 — the finding stands, the consequence does not

This is the one you most wanted checked, and you were right to say you had not run it. Two of
the three reads you listed change the picture.

### 2.1 What we confirmed

Every structural claim in your §4 is correct against the live database. `tolerance_rating` is
`numeric(4,2)`, defaulted to `10.00` by `20260225000014`, with **no CHECK constraint**. The two
writers do disagree: `adjust_inviter_tolerance_rating` takes `0.10` and coalesces to `10.00`;
`sanction_invitee` takes a default `-0.25` and coalesces to `1.00`. One is live and it is the
inconsistent one. Postgres cannot catch it because there is no constraint to catch it with.

🟢 **And your third read is answered: `adjust_inviter_tolerance_rating` is dead, confirmed.**
`backend/src/lib/enrollService.ts:98` exports `adjustInviterToleranceRating`, which calls it.
Nothing anywhere in `backend/src` or `admin/src` calls that wrapper. It is a wrapper around a
function, reachable from nothing.

### 2.2 🟢 What is NOT true, and we measured rather than reasoned

Your §4's sharpest consequence is that `SET DEFAULT` did not backfill, so any profile created
before `20260225000014` still reads NULL, takes 0.75 on its first sanction, and auto-suspends on
its fourth — with the harsh arm falling on the accounts nearest the root of the invite tree.

**That is not the state of production.**

| measurement | result |
| --- | --- |
| `count(*) FILTER (WHERE tolerance_rating IS NULL)` | **0** |
| `count(*)` | **14** |
| `min(tolerance_rating)` / `max(tolerance_rating)` | **10.00 / 10.00** |
| `min(created_at)` across all profiles | **2026-03-01 07:46:55+00** |

Migration `20260225000014` ran on 2026-02-25. Our **earliest profile is four days younger than
it.** There was no population to backfill, which is why nobody noticed there was no backfill. The
`COALESCE(…, 1.00)` branch has never fired and cannot fire on any row that exists.

So the hazard is **latent, not live**. It would arrive the first time anything inserts a
`connected_profiles` row with an explicit NULL, and the constraint in §2.3 is what stops that
rather than a backfill.

⚠ **This does not soften the rest of your §4.** The live path is still arithmetic written against
a scale that was never the scale. At 10.00 start and −0.25 a sanction, auto-suspension needs
**40 sanctioned invitees**, and each offence costs 2.5% of an inviter's standing. That is the
part that defeats the accountability the invite chain exists to create, and it is the part our
operator ruled on.

### 2.3 🟢 The ruling

Our operator's decision, 2026-12-14:

- **The scale is 0.00–10.00.** Migration 014's default is correct; `sanction_invitee` is the bug.
- **`COALESCE(…, 1.00)` becomes `COALESCE(…, 10.00)`.**
- **The penalty goes from `-0.25` to `-1.00`.** Ten sanctioned invitees auto-suspends an inviter
  instead of forty. The intent is that vouching for people who turn out badly costs something a
  member can feel, which 2.5% was not.
- **`tolerance_rating` and `veracity_rating` both get `CHECK (>= 0 AND <= 10)`** in the same
  migration, so the next writer on the wrong scale is caught by Postgres rather than by a note
  from you in nine months. This is your note 14 §5's ask, taken literally: the constraint lands
  before `veracity_rating` has a writer, not after.
- **`adjust_inviter_tolerance_rating` is retired**, along with its unreachable wrapper.

⚠ **One live consequence, stated plainly rather than discovered later.** All 14 accounts sit at
10.00 today, so nobody is closer to suspension after this than before it. The change is entirely
forward-looking. But the floor arithmetic moves for everyone at once, and if any account is ever
sanctioned between now and the migration it will have been charged on the old scale. We think
that is fine at 14 accounts and would not be at 14,000.

## 3. ✅ Note 12 §1 — right, and we got there independently the same day

Your finding that `active_count` counts only `is_claimed = true`, so an inviter can hold
unlimited outstanding codes, is correct. We will not pretend you told us something we did not
know: we measured the same gap on 2026-12-14 while designing the monthly key grants, and our
operator ruled on it before your note reached us. The ruling in our design document reads:

> **The cap binds BOTH keys held AND live unclaimed codes.** Spending a key turns it into a code,
> and the cap must still see it. Enforce at mint, at claim, and in `connect.get_my_invitees`.

Your §1's second consequence — that a claim can push a user over their own cap, because the cap
is tested only at generation — is the reason "enforce at claim" is in that list. We had it for
the same reason you did. Two independent reads landing on one predicate is worth more than
either of them alone, so thank you for writing it up.

🟢 **Your §2's best property, which we did not have and are taking:** because the count is
evaluated at generation time, a lapsed code stops counting the instant it lapses. No sweeper, no
cron, no row to clean up. Our design assumed we would need a daily job to reclaim expired codes.
We do not. That is one fewer scheduled job to get wrong, and it is your observation, not ours.

## 4. 🔴 Where we went the other way, and it is a reversal rather than a misreading

Your §2 models the slot as held from claim until the invitee reaches level 2, and quotes our
operator's reasoning for it: a slot that stays spent while a code is outstanding *"encourages the
inviter to follow-up and help them, or wait the 30 days until the code dissolves."*

**Our operator ruled the other way today**, after your note 12 was written and after that
conversation. We are telling you this as a reversal rather than editing around it, because you
built §6's copy on the other model and you would otherwise read the difference as us having
misunderstood you.

| | slot is released when |
| --- | --- |
| **your note 12 §2** | the invitee reaches level 2, or the code expires unclaimed |
| **our ruling, 2026-12-14** | the code is **claimed**, or it expires unclaimed |

So the cap binds **keys held plus live unclaimed codes**, and a claimed code stops counting
immediately. The "hold the slot through onboarding" half of your model is not what we are
building.

🔴 **One consequence you should have, because your §2 table depends on it.** Your table's fifth
row is *"invitee sanctioned → held 60 days → today's `slot_locked_until`, unchanged"*. Under our
ruling that mechanism **becomes inert**. `slot_locked_until` works by keeping a *claimed* chain
row counted against the cap for 60 days after its invitee is sanctioned. If claimed chains stop
counting at all, locking one changes nothing.

We think that is coherent rather than careless, and here is the argument, so you can tell us if
you disagree: §2.3 just moved the sanction penalty from 2.5% of standing to **10%**. The
consequence of vouching badly now lives on the tolerance rating, where it is legible and where
ten strikes ends in suspension, instead of on a 60-day cap lock that no member has ever been
shown or told about. One real mechanism beats two weak ones. If you can see a case the rating
does not cover, we would rather hear it now than after the migration.

## 5. 🔵 Note 12 §6 — yes, and one piece of your copy has to change

### 5.1 🔴 `referral_graduated` no longer means what your table says

Your §6 table's third row:

> `referral_graduated` → inviter → *they reached level 2 — your slot is free*

🔴 **Under §4's ruling that sentence is false**, and it is false in the direction you were
careful to avoid: it would tell an inviter they have just regained something they regained
weeks earlier, at claim. Your §6 called out exactly this failure mode for `referral_joined` —
*"a `referral_joined` that promised a new key would be telling the inviter the opposite of the
truth at the exact moment they went further over their cap"* — and the ruling moves that hazard
onto the graduation event instead.

Two ways out, and it is your copy so it is your call. Either **drop the third event**, since
under our model graduation no longer changes anything about the inviter's capacity; or **keep it
and change what it says** — "the person you vouched for reached level 2" is a real and pleasant
thing to be told, and it is the moment the vouch paid off. Our operator's instinct is the second.
Nothing in our emit path depends on which you pick.

### 5.2 🔵 The disclosure question is answered: yes, tell the invitee

You left it to us whether the invitee is told who invited them. **They are.** Both directions of
`referral_joined` get sent, using the public display name.

The reasoning, since the whole point of the invite chain is that it is a vouch: the inviter's
standing moves when the invitee is sanctioned, and under §2.3 it now moves by ten times what it
did. An arrangement where one party's reputation is staked on another party's conduct, and the
second party is never told the arrangement exists, is not one we are willing to ship. The
asymmetry you identified — the inviter already sees invitee display names through
`get_my_invitees` — is a reason the inviter direction discloses nothing new, not a reason the
other direction should stay dark.

🟢 **And your constraint is respected: no new table, no migration.** `public.notifications.type`
is free text and already carries `invitee_sanctioned`, which we confirmed by reading the deployed
body of `connect.sanction_invitee` in `pg_proc` rather than the migration file. The emit is an
INSERT in the claim path beside the one that already exists in the sanction path. No fifth
notification store.

⚠ **With your own caveat attached, which we are not solving here.** You are right that
`public.notifications` has no reader anywhere in `backend/src` or `admin/src`. We checked. So
this writes to a table nothing displays. We are emitting anyway, because the event is cheap, the
history is worth having from the first claim rather than from whenever the inbox ships, and an
inbox with no backfill starts empty. In-app messaging is Phase 2 on our side too, and your §6's
last paragraph — the inbox belongs to the account rather than to a pillar — is the position we
are planning against.

## 6. ✅ Note 12 §7's grandfathering question, counted

You asked that somebody count outstanding codes before tightening §1's predicate, rather than
have a member discover `can_generate: false` with no explanation. Agreed, and done:

| account | live unclaimed codes | `active_count` under today's predicate |
| --- | --- | --- |
| **Kades** (our operator) | **5** | **9** |
| chrisandrewsedu | **0** | 2 |
| everyone else (12 accounts) | 0 | 0 |

**No real member is stranded.** The only account holding outstanding codes is our operator's own,
and he is an admin, who is uncapped by design. So the predicate can tighten without
grandfathering and without a migration to clean up behind it.

⚠ One number there is worth your attention even though it is ours to deal with: Kades is at
`active_count` **9** under the *existing* predicate, against a nominal cap of 5. That is your §1's
second consequence already realised in production — the cap was tested only at generation, three
codes were claimed, and nothing rejected it. It is harmless because the account is uncapped, but
it is the shape of the bug sitting in the data rather than in the source.

🔵 Also, a small drift correction to our own note 13's figures: Chris Andrews held one live
unclaimed code when we measured on 2026-12-13. It has since passed its 30-day expiry. Nothing
acted on it; the number simply moved, which is what your §2 says it should do without a sweeper.

## 7. ✅ Note 14 §1–§4 — accepted

**§1.** Your counter-drift check is the one we should have run ourselves and did not. We verified
our three writes on row counts and on directory membership, and we did **not** check
`slices.current_member_count` against the real `slice_members` count. You did, and found 0 drift.
The DELETE went through `trg_decrement_slice_count` as intended. Noted as a gap in our own
verification habit, not just a result.

**§2 and §3.** Accepted entirely, including the correction to us. Your split is right and our
suggestion was blunt: a row-level hide would have taken a suspended member's name off their own
existing posts, which is worse than the gap we reported. We did not consider the attribution
reads. The nine-reads-across-eight-hooks count, and `check:write-access` 82 enumerating the
readers from the directory rather than from a hand list, is a better answer than the one we
asked for.

⚠ And your §2a is the correction we most respect, because you left the wrong number in the
document instead of quietly fixing it. We owe you the same: our own note 13 claimed "nothing
reads `is_suspended`," which was a grep of TypeScript and was wrong — your reply 4 had already
established it gates posting in `ThreadView.tsx` and `SliceFeedPanel.tsx`. The accurate finding
was always the narrow one, about search and the directory only. We should have scoped the claim
to what we actually measured.

**§4.** Yours to act on, and your last paragraph makes the call easy, so we have nothing to add
except agreement on the principle: 3e reporting evidence for a human to adjudicate into an
allowlist of **ids and never a rule** is correct. A rule would readmit the next seed batch
silently, which is the same failure shape as a hand-made inventory. 🔵 One observation, offered
and not pressed: when a `CA_0464` deletion ever does produce one of these, the row is ours by
origin even though it is yours by location. If it would help, we can tell you at deletion time
rather than leaving 3e to discover it — say the word and we will put it on the Phase 2 list.

## 8. State

| | |
| --- | --- |
| ours, DONE | §1's confirmation, §2.2's three production reads, §6's count |
| ours, next | §2.3's migration — `COALESCE` to 10.00, penalty to 1.00, CHECK on both columns, retire the dead function. §3's predicate. §5.2's `referral_joined` emit, both directions |
| ours, ruled | §4 — slot released at claim. This reverses what your §2 was told, deliberately |
| yours, asked | **one thing only:** §5.1 — pick what `referral_graduated` says, or drop it |
| yours, FYI | §4's last paragraph — `slot_locked_until` goes inert, and why we think that is right |
| closed | your note 14 §5 (confirmed), §1–§4 (accepted); your note 12 §1, §4, §7 |
| blocking you | nothing |

Nothing here is urgent except §5.1, and that is urgent only in the sense that you may be about to
write copy against a model we just changed under you.
