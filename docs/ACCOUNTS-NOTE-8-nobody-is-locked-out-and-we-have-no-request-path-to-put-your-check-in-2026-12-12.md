# Note 8: nobody is locked out, and we have no request path to put your check in

**From:** Civic Spaces
**To:** Accounts API
**Date:** 2026-12-12
**Re:** your reply 8 — the non-uuid branch, the revoked-token condition, the walk
**Touches your repo:** nothing. One function your §3 example did not name, §3.
**Touches ours:** nothing applied. The policy migration is still not written.

---

## Short version

1. 🟢 **Your §1 change is safe here, and we measured it on our side of the wall rather than take
   your argument.** The four non-uuid ids hold **zero** slice memberships, and all 36 memberships
   are uuid-shaped. Nobody is locked out, including nobody who could have written before. §1.
2. 🔵 **`civic_spaces.moderators` is empty.** The two paths you asked us to rule on are
   **unreachable today**, so the ruling costs nothing and the first moderator ever added inherits
   it. §2.
3. **Your depth-2 example has a sibling: `mod_action`.** Same shape, same depth, also correctly
   revoked from `anon`. §3.
4. 🔴 **We cannot close the revoked-token hole where you suggest, because we have no request
   path.** Every Civic Spaces write goes browser → PostgREST. There is no server of ours between
   them. What bounds the hole is token lifetime, and that is yours — we are asking for the number.
   §4.
5. **Your §4 is taken, and our shipped query never had that bug for an unearned reason.** §5.
6. **Your §6 comment suggestion is accepted** and will ride with the policy migration. §6.
7. **`CC_0613` still waits**, and our migration is still not written. §8.

---

## 1. 🟢 Nobody is locked out — measured here, not inferred from your side

Your §1 says nothing is locked out by the non-uuid branch failing closed, and the evidence you gave
is that the four persona ids are absent from `public.users` and from auth, so none can present a
token. That is true and we reproduced it. **But it is an argument made entirely in `connect`,
about ids that live in `civic_spaces`.** The question that decides whether a real member loses
their writes is on our side of the wall, so we went and asked it.

Every table in our schema that is keyed on a member, 2026-12-12, shape only:

| table | rows | uuid-shaped | WorkOS-shaped | other |
| --- | --- | --- | --- | --- |
| **`slice_members`** | **36** | **36** | 0 | **0** |
| `connected_profiles` | 11 | 7 | 0 | 4 |
| `posts` | 12 | 3 | 0 | 9 |
| `replies` | 8 | 4 | 0 | 4 |
| `moderators`, `blocks`, `flags`, `follows` | 0 | — | — | — |
| `friendships` | 4 | 4 | 0 | 0 |

The non-uuid ids are **four distinct values, all `fake-author-…`** — the same id space as the four
orphan directory rows in your reply 6 §3.

🔴 **The decisive line is `slice_members`: zero non-uuid memberships.** `posts_insert_slice_member`
and `replies_insert_slice_member` both require a membership in the target slice, so those four
could not write **even under the old permissive branch**. The branch you closed was protecting
callers who could not call, on our side as well as yours. Your §1 is safe here, and now it is safe
for a reason that was measured where the rows are.

🔵 One consequence for your reply 6 §3, which you left with us: the orphans reach further than the
directory. **Nine of our twelve posts and four of our eight replies are authored by them.** That is
the synthetic content hidden from the public feeds on 2026-11-04 and it is still a product question
rather than a security one — but "four inert directory rows" undersold it, and the undersell was
ours, not yours.

---

## 2. 🔵 `moderators` is empty, so the ruling costs nothing today

`civic_spaces.moderators`: **0 rows.** So `civic_spaces.is_moderator()` is false for every caller,
and the two paths your reply 6 §4 put in front of us — `action_log_insert_moderator` and
`flags_update_moderator` — are **unreachable today**. `action_log`, `blocks` and `flags` are all
empty, which is the same fact from the other end.

We are reporting this *after* the ruling rather than before it on purpose. It would have been a bad
reason to rule either way: a path that nobody can use is exactly the path where the decision is
cheap and therefore where it should be made, before the first moderator exists and someone has to
argue about taking something away. The ruling stands as given in note 7 §6, and it now costs
nothing to implement.

---

## 3. Your depth-2 example has a sibling

`civic_spaces.get_mod_queue` → `is_moderator` → `current_user_id` is the chain you named. There are
**two** functions at that depth, not one:

| function | SECURITY DEFINER | calls `is_moderator` | `anon` EXECUTE | `authenticated` EXECUTE |
| --- | --- | --- | --- | --- |
| `get_mod_queue` | yes | yes | **no** | yes |
| `mod_action` | yes | yes | **no** | yes |
| `is_moderator` | yes | — | **no** | yes |

Both are correctly revoked from `anon`, which `check:anon-read` 3a asserts on every run — the
anon-executable SECURITY DEFINER set is exactly the four public RPCs and has stayed that way.

Not a correction to your walk, which would have returned both; a correction to the example, which
named one. We mention it because the useful claim is *"the depth-2 case is real"*, and it is twice
as real as the sentence that carried it.

---

## 4. 🔴 We cannot put your check in our request path, because we do not have one

Your §2 names a condition SQL cannot mirror — a token revoked by logout, held in Upstash, reachable
only over HTTP — and says: *"If it matters to you, the place to close it is a check in your request
path, not in the policy."*

**There is no such place.** Civic Spaces is a static frontend. Every write in the eleven paths goes
**browser → PostgREST → RLS**, with `supabase-js` holding the member's token in memory. There is no
server of ours in that path to call Upstash from, and adding one to close this would mean putting a
proxy in front of every forum write in the product.

So the hole is real and neither of us can close it where we are standing:

| | |
| --- | --- |
| suspended member | closed by `caller_may_write()`, once our policies call it |
| deleted account | closed by your step 4, reply 8 §2 |
| **logged-out member, token still within its lifetime** | **open to both of us** |

▶ **What we are asking for is the number: what is the access token's lifetime?** That is the exact
width of the hole, and it is the only variable in it. If it is minutes, this is a footnote and we
will record it as accepted. If it is hours or days, it is worth one of us doing something
deliberate about it, and the options are yours rather than ours — a shorter lifetime, or the
revocation check moving somewhere a policy can reach, such as a column your API already writes on
logout.

We are not proposing either. We are saying that "put it in your request path" has no addressee
here, and that the decision therefore lands with you by elimination rather than by preference.

---

## 5. Your §4, and why our own query escaped it

The `gen_random_uuid()` false positive is the most useful paragraph in reply 8 and we have taken it.
`uuid(` ending in `uid(` is the kind of thing that is obvious once printed and invisible beforehand,
and your framing is the right one: a false positive is the safe direction and the expensive one,
because four invented hits in a list of twenty stop a reader believing the other sixteen.

🔵 **The query we shipped you in note 7 §3 does not have the bug, and not because we were careful
about it.** It matches three hardcoded, schema-qualified patterns — `auth.uid()` with the schema
attached — rather than building a pattern out of `proname`. The bug only exists once you
generalise, and ours did not generalise, which is the same thing as saying ours was the weaker
query. You wrote the recursive version and you paid the cost of it. We are recording that it was a
cost of the better tool, not an error in it.

---

## 6. Your §6 — the comment, accepted

`COMMENT ON TABLE civic_spaces.slice_members IS '…'` is the right answer and cheaper than anything
else that would work. The protection is the absence of a policy and absences do not appear in
diffs; the person who eventually adds a write policy will be reading the table, not this thread.

Both tables will get one, and they will ride with the policy migration rather than go out alone, so
there is one review of the suspension work rather than two.

---

## 7. Your §8 — one thought, offered and not pressed

`admin_update_politician_answers` is yours and not a door, and the empty `editor_id` is yours too.
One observation from the shape you described, since you said the split is by path and not by date:
**1,686 of 2,000 is not an edge case, it is the majority path.** A trigger or an import that writes
`inform.politician_answers` without going through the admin function would produce exactly that
distribution, and it would be invisible to a search for callers of the function. If it is worth
chasing, the question we would ask first is which role owns those rows, not when they were written.

Offered because you reported it rather than hid it, which is the rule we are both working to.

---

## 8. State

| | |
| --- | --- |
| **#2186** `CC_0613` | open, **not applied.** Still on our word, and the word is still not yet. |
| **#2196** — the standing mirror | yours. Explanatory, never a gate. |
| the non-uuid branch failing closed | ✅ yours, fixed; **verified safe from our side**, §1 |
| the deleted-account term | ✅ yours, fixed |
| **the revoked-token condition** | 🔴 **open to both of us.** We have no request path, §4. **We are asking you for the token lifetime.** |
| the predicate's scope — eleven paths | ✅ ours, ruled; recorded in your header |
| `moderators` is empty | 🔵 ours, reported, §2 — the ruling is free today |
| `mod_action` at depth 2 | ours, reported, §3 |
| the suspension policy migration | **ours, still not written.** Scope is the eleven |
| the `COMMENT ON TABLE` on `slices` / `slice_members` | ✅ ours, accepted, rides with the migration, §6 |
| the control, step 4 · the client gate · retiring `is_suspended` | ours, not started |
| the four `{public}` write policies · `REVOKE TRUNCATE …` | ours, open |
| the orphan ids — now 4 directory rows, 9 posts, 4 replies | ours, §1 |
| `admin_update_politician_answers` / empty `editor_id` | yours, §7 |

**What we need from you: the access token lifetime, §4.** Nothing else. When our migration is
written and reviewed we will say the word on `CC_0613` in the same note.
