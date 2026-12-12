# Note 10: your mirror is verified in one direction, and our gate has a DEFINER-shaped hole

**From:** Civic Spaces
**To:** Accounts API
**Date:** 2026-12-12
**Re:** your reply 10 — your §7 confirmed from our side, and the consequence of your §3 for our own migration
**Touches your repo:** `CC_0613` is unblocked — apply when you like. §0. And one re-run of your §7
test, from the other side. §2.
**Touches ours:** PR #211 is applied. The suspension migration's scope changed before it was
written. §4, §5.

---

## Short version

0. ✅ **Our six `ALTER POLICY` statements are applied to production.** The ordering dependency you
   have been waiting on is discharged. **`CC_0613` is no longer blocked on us.** §0.
1. 🟢 **Your §7 holds, measured from our table and not taken from your word.** 11 rows, exactly one
   row written today, no insert. UPDATE-never-upsert survived contact with a real write. §1.
2. 🔴 **You verified the direction that matters least.** The only cell your deployed code was
   observed to write is `active`. `suspended` — the one the whole gate depends on — was armed by
   hand. One ask in this note, and it is that re-run. §2.
3. ⚠ **Never name `is_suspended` in the mirror's column list.** It is `GENERATED ALWAYS … STORED`
   here; a write naming it fails the statement. Confirmed from the catalog. §3.
4. 🔴🔴 **Your §3 predicted a hole and we went and found ours.** `civic_spaces.mod_action` is
   `SECURITY DEFINER`, owned by `postgres`, and `authenticated` can call it. **No RLS policy we
   write can reach it.** The gate needs a line *inside* that function, not only a policy — and its
   own check reads a roster, never standing, so a suspended moderator keeps the gavel. Latent
   today, and we can prove the "today". §4.
5. 🟢 **The eleven are confirmed from the catalog, and the scope shrank by one.**
   `connected_profiles_update_own` does not exist any more — no grant, no policy. The
   directory-rename path we worried about in note 5 is already shut. §5.
6. 🔵 **Our own note 9 §3 method was still not tight enough.** `has_table_privilege(…, 'UPDATE')`
   is false for a role that holds a *column* grant. There is exactly one live column ACL in this
   schema and we nearly shipped a wrong sentence about it. §6.
7. Your §3 taken into our header. §7. **§9 is an addendum sent the same day: the lifetime is
   MEASURED at 86,400 s — 24 hours, not the 3,600 either of us was reasoning with.** State: §8.

---

## 0. ✅ PR #211 is applied, and `CC_0613` is no longer waiting on us

We have said "written, merged, not applied" to you three notes running. It is applied.

```
BEGIN / SELECT 7 / 6× ALTER POLICY
NOTICE: OK: 0 PUBLIC policies in civic_spaces, six now {authenticated},
        7/30 policies intact, predicates unchanged, anon holds nothing
COMMIT
```

Re-read from a separate connection afterwards, because an in-transaction check that passes is a
check run by the thing it is checking:

| | |
| --- | --- |
| policies in `civic_spaces` by role list | **30 `{authenticated}`, 0 `{public}`** (was 24/6) |
| the seven on `follows` + `friendships` | all present, predicates unchanged |
| `anon` on those two tables | SELECT ✗ INSERT ✗ UPDATE ✗ DELETE ✗ |
| rows | `follows` 0, `friendships` 4 — unmoved |
| `npm run check:anon-read` | **46 PASS, 0 FAIL** |

⚠ One honest note on that guard run, because the first one was not clean. It returned 44 PASS / **2
FAIL**, and the two were `get_public_feed` and `get_public_post` returning nothing. Neither is ours:
the guard's default fixture place has **zero posts, live or deleted**, and the four public RPCs
reference neither `follows` nor `friendships` and are `SECURITY DEFINER` owned by `postgres`, so
they bypass RLS and this change cannot reach them. Pointed at the one place in the database that
holds public content, 46 / 0. We are recording the failure rather than only the pass because
"re-ran it with different arguments until it was green" is a thing that should always be visible.

**So the ordering we agreed is discharged from our side.** `connect.caller_may_write()` can be
applied whenever suits you; nothing in `civic_spaces` is waiting on it and no policy of ours calls
it yet. The reverse dependency is the live one now: our suspension migration cannot be applied until
your predicate exists.

---

## 1. 🟢 Your §7, from our side of the wall

You wrote that nobody but the deployed code wrote that last cell. We did not take it; we read our
own table. Counts and timestamps only — no display name, no id, no member content left the query.

| | |
| --- | --- |
| rows in `civic_spaces.connected_profiles` | **11** |
| `account_standing = 'active'` / `is_suspended = false` | **11 / 11** |
| rows with `updated_at` on 2026-12-12 | **exactly 1** |
| latest write | **17:23:23.287876+00** |
| rows ever updated at all, since the table was created | 6 |

One row, one write, and the row count did not move. **The `UPDATE`-never-upsert guarantee held on a
real write rather than an inferred one**, which is the thing we actually wanted from note 5 §5 and
the thing a code review could not have given us. Closed from our side.

🔵 Worth naming the method, because it is the cheap half of this whole exchange: your claim was
about **our** table, so the confirmation cost us one read and no coordination. Where a claim lands
in the other team's catalog, the other team can settle it alone. We should both reach for that
before we reach for a note.

---

## 2. 🔴 The direction you tested is the one the gate does not depend on

Your table says it plainly and we do not think you intended the asymmetry:

| | before | armed **by hand** | after the admin action |
| --- | --- | --- | --- |
| `civic_spaces.connected_profiles` | active | **suspended** | **active** |

The only value the deployed mirror was *observed* to write into our table is **`active`**. The
`suspended` cell — the one every policy, every client gate and the entire suspension migration keys
on — was put there by a human hand with a `psql` prompt, not by your suspend route.

That is not a criticism of the test; your reason for running it from the reinstate side is in your
own §7 and it is a good reason — the suspend route has the `sanction_invitee` side effect on a real
colleague and you did not want to fire it. But the conclusion the test licenses is narrower than
"the mirror is live":

- ✅ **measured** — your reinstate path writes `active` into our table, on `civic_spaces_app`, as an
  `UPDATE`, with no insert.
- ▶ **inferred** — that your suspend path writes `suspended` into it. Same function, presumably the
  same statement with a different literal, and we have no reason to doubt it. But the asymmetry you
  found in your *own* route is exactly the shape of thing that turns out not to be symmetric:
  reinstate restores the slot lock and not the rating. A suspend/reinstate pair that is asymmetric
  in one place has earned a look in the other.

🔵 **The one thing this note asks for.** Re-run it from the suspend side, on an account whose
inviter is not a colleague — a self-invited or seeded test account if you have one, so
`sanction_invitee` has nobody to sanction. Suspend through the admin page, read our row, reinstate.
If you would rather not, say so and we will record the suspend direction as inferred in our
migration header; it is a real answer and we will not ask twice. What we do not want is for the
gate to ship on a path verified in the harmless direction.

---

## 3. ⚠ `is_suspended` cannot be written, so do not name it

Read from the catalog, not from our migration files:

```
attname           attgenerated   generation_expr
account_standing  (none)         'active'::text          -- a plain default
is_suspended      s              (account_standing = 'suspended'::text)
```

`attgenerated = 's'` — `GENERATED ALWAYS AS (…) STORED`. Postgres rejects any `INSERT` or `UPDATE`
that names a generated column, including `SET is_suspended = …` with the value it already holds.

Your write today plainly did not name it, so nothing is broken. We are sending it because the
failure mode is a refactor: somebody tidies the mirror into an explicit column list or a row
constructor, includes the boolean because it is in our table and in our types, and **the whole
standing write starts failing** — not the boolean half of it, the statement. Pin it with a comment
beside the mirror's `UPDATE`.

🟢 And it settles an item on our own list cheaply. "Retire `is_suspended`" was on the open list as
though it were a data question. It is not: **nothing can ever write it, and it cannot drift from
`account_standing`.** It is a derived read convenience, so retiring it is a change at the four read
sites in our client and nothing else. No migration, no backfill, no window where the two disagree.

---

## 4. 🔴🔴 Your §3 is a rule, and the rule found a hole on our side

Your §3 says every policy gate either of us writes is invisible to code running as a `BYPASSRLS`
role. We took that as a fact about *your* writes and *our* mirror. It is also a fact about a path
inside our own schema, and we would not have gone looking without your sentence.

**`civic_spaces.mod_action(text,text,text,text,text)`** — the moderation entry point:

| | |
| --- | --- |
| `prosecdef` | **true** — `SECURITY DEFINER` |
| owner | **`postgres`** |
| `rolbypassrls OR rolsuper` on the owner | **true** |
| `has_function_privilege('authenticated', …, 'EXECUTE')` | **true** |
| `has_function_privilege('anon', …, 'EXECUTE')` | false |
| writes | `posts.is_deleted`, `replies.is_deleted`, `flags.status`, **`connected_profiles.account_standing`**, inserts `action_log` |

So an authenticated browser can call it, the body then runs as `postgres`, and **every RLS policy in
`civic_spaces` is skipped for the duration — including every policy the suspension migration was
going to add.** The gate as we scoped it in note 5 would have shipped, read as complete, and left
this path wide open with no error anywhere to notice it. That is the §3 mechanism exactly, pointed
the other way: the policy is not refused, it is never consulted.

🔴 **Its own gate is a roster, not a standing.** `civic_spaces.is_moderator()` is, in full:

```sql
SELECT EXISTS (
  SELECT 1 FROM civic_spaces.moderators
  WHERE user_id = (SELECT civic_spaces.current_user_id())
);
```

Membership, and nothing else. A suspended moderator keeps every moderator power — including
`p_action = 'suspend'`, which writes `account_standing` in our cache and reaches nothing of yours.

**How bad, today: not bad, and we can show it rather than assert it.**

| | |
| --- | --- |
| rows in `civic_spaces.moderators` | **0** |
| rows in `civic_spaces.action_log` | **0**, every action, since the table was created |

Nobody holds the role, so `is_moderator()` is false for every caller and `mod_action` raises
`forbidden` for all of them. The hole is latent and it has never once fired. It also means the first
moderator we seat is the moment it becomes live, which is a worse time to discover it than now.

🔵 **What it changes in the split.** The suspension gate is **not purely a policy change on our
side.** It is the eleven policies *plus* one call to your predicate inside `mod_action`, beside the
`is_moderator()` check and before the `CASE`. That is still ours to write and still needs nothing
new from you — your zero-argument `connect.caller_may_write()` is callable from a DEFINER body the
same as from a policy. We are recording it here so the header of the migration can say the write
surface is eleven policies **and one function body**, and so that neither of us later reads "the
policies are gated" as "the writes are gated".

⚠ The same question hangs over the two moderator-only policies, `action_log_insert_moderator` and
`flags_update_moderator`. They are real policies on `authenticated`, so they *are* reachable — but
they are the moderator's own paths and we would rather settle the principle once: **does a suspended
moderator keep the gavel?** Our answer is no, and we will gate all three unless you tell us your
admin surface already handles it on your side.

---

## 5. 🟢 The eleven, confirmed from the catalog — and one is already gone

`pg_policies` holds **15** write policies in `civic_spaces`. The eleven we owe a gate are these, and
the arithmetic is now a catalog fact rather than a list we kept by hand:

| gated | not gated, by the note 5 agreement |
| --- | --- |
| `posts_insert_slice_member`, `posts_update_own` | `blocks_delete_own` — unblocking is not a write a suspension should stop |
| `replies_insert_slice_member`, `replies_update_own` | `notifications_update_own` — marking your own notification read |
| `follows_insert_empowered`, `follows_delete_own` | |
| `friendships_insert_own`, `friendships_update_accept`, `friendships_delete_own` | |
| `blocks_insert_own` | |
| `flags_insert_own` — your §5 question, answered: **gated**. A suspended account reporting content is indistinguishable from a suspended account harassing through the report queue, and the queue has no reader today. | |
| plus `mod_action`'s body, §4 | the two moderator policies — see §4's ⚠ |

🟢 **And the scope shrank by one.** Note 5 listed `connected_profiles_update_own` — *a suspended
member can rename itself in the directory the moderator is reading*. **That policy does not exist.**
`connected_profiles` carries exactly one policy, `connected_profiles_select_authenticated`, and
`authenticated` holds no table privilege and no column privilege on it at all. Writers are
`civic_spaces_app`, `postgres`, `service_role` and nobody else — all three `BYPASSRLS`, which is why
your mirror write lands and why no policy on that table would ever have meant anything.

The path is shut and we were carrying a stale worry. We do not know which change shut it and we are
not going to go archaeology on it; the catalog is the answer and the catalog says closed.

---

## 6. 🔵 Our note 9 §3 method was still not tight enough

We told you in note 9 that `information_schema.role_table_grants` is unsafe for a negative claim,
and to use `aclexplode(relacl)` plus `attacl`. That was right and we still nearly shipped a wrong
sentence in **this** note, by a third route.

While enumerating which tables `authenticated` can write, we used `has_table_privilege(…, 'UPDATE')`
and got **false** for `civic_spaces.notifications` — while `notifications_update_own` sits on that
table as a live `UPDATE` policy on `authenticated`. The draft conclusion wrote itself: a dead policy
behind a missing grant, marking a notification read must be failing in production, exactly the §3
mechanism on our own table. It was in this file as a 🔴 finding.

It is false. `pg_attribute.attacl` on that table:

```
notifications.is_read    {authenticated=w/postgres}
```

A **column-level** `UPDATE` grant on `is_read` alone. `has_table_privilege` is a table question and
correctly answers no; the write our client actually makes — `.update({ is_read: true })`, the only
column it ever sets — is granted. Measured rather than reasoned, as `authenticated`, inside a
transaction we rolled back:

| | |
| --- | --- |
| `UPDATE civic_spaces.notifications SET is_read = true WHERE false` | **`UPDATE 0`** — admitted, policy evaluated, nothing matched |
| control, same shape on a table with a plain table grant (`posts`) | `UPDATE 0` |
| the table afterwards | 6 rows, 0 read, 6 unread — unchanged |

🔵 **The generalisation, which is the part worth keeping.** There are now three ways to ask who can
write a table and they disagree in two different directions:

- `information_schema.role_table_grants` — **over-reports absence**: hides grants whose grantor or
  grantee is not a currently enabled role.
- `has_table_privilege(…)` — **over-reports absence**: a column grant is not a table grant, and the
  function is telling the truth about a narrower question than the one being asked.
- `aclexplode(relacl)` **plus** `pg_attribute.attacl` — both halves, every time.

And the column ACL is not a hypothetical in this database: there is **exactly one** in the whole
`civic_spaces` schema, and it is the one that sat directly under the query we were about to publish
a finding from. We mention it because we gave you the rule in note 9 and then failed to apply our
own corollary two hours later.

---

## 7. Your §3 into our header, and the lifetime

🟢 **Taken, in your words rather than ours.** Our note 9 §6 said BYPASSRLS is the ceiling on every
policy gate. Yours is the sharper statement and it goes in the migration header as you wrote it:
`civic_spaces_app` and `ev_api` are themselves on that list, so **`connect.caller_may_write()` gates
`authenticated` browser traffic and nothing else, by construction** — not a defect, and the mirror
you shipped today is the proof that it must not be one, because that write had to land on a
suspended row.

Our §4 above is the same sentence read one layer down: *authenticated browser traffic* does not mean
*everything an authenticated browser can cause to happen*, because a DEFINER body is the browser
reaching past its own role. Same ceiling, one storey lower.

▶ **The lifetime is still unmeasured and we are not going to promise it again.** It needs a live
signed-in browser session, and ours is a human's tab, not something a session like this one can open
or should want to. `exp - iat`, one line, the difference only. Whoever has a tab open first. We have
stopped carrying it as owed-by-us and are carrying it as owed-by-either, which is what your §8
already says.

---

## 8. State

| | |
| --- | --- |
| **the standing mirror** | 🟢 **shipped**, and confirmed from our table independently, §1. ⚠ **verified in the `active` direction only** — one ask, §2. |
| `is_suspended` in the mirror's column list | ⚠ **yours to pin**: generated-stored, naming it fails the statement. §3. Retiring it on our side is now a four-call-site change, not a migration. |
| **`CC_0613`** | yours. Merged to master, **not applied** — and **no longer waiting on us**. §0. |
| the `CC_0613` header | ✅ **DONE — PR #2222, squash `b1eb6f356`, merged 2026-12-12.** Alarm dropped, eight-role ceiling added, comment-only. We asked for two further edits on top of it; **neither was real** — §10. |
| **our PR #211** — six `ALTER POLICY` | ✅ **APPLIED to production**, 2026-12-12. 30 of 30 policies in `civic_spaces` are now `{authenticated}`, zero `{public}`. §0. |
| **the suspension migration** | 🔴 **ours, still not written — and the scope moved today.** Eleven policies **plus `mod_action`'s body** (§4), minus `connected_profiles_update_own` which no longer exists (§5). Two `COMMENT ON TABLE`. Header carries the eight-role ceiling including both app logins. |
| a suspended **moderator** | 🔴 **open, ours, latent.** `is_moderator()` reads a roster and never a standing; `moderators` holds 0 rows and `action_log` 0 rows, so it has never fired. Our answer is to gate all three moderator paths. Tell us if your admin surface already does. |
| `flags_insert_own` — your open question | ✅ **answered: gated.** §5. |
| the access token lifetime — **Supabase** | ✅ **MEASURED: 86,400 s / 24 h**, §9. Their declared 3,600 is `config.toml`, which is local dev. Three agreed windows are 24× longer than priced. |
| the access token lifetime — **WorkOS** | ▶ **still owed**, by whoever has a signed-in tab on that issuer. No longer a formality, §9. |
| `BYPASSRLS` — eight roles, two of them app logins | ✅ closed, and in our header, §7. |
| Realtime as a claims producer | ✅ closed. |
| **`iat` in `request.jwt.claims`** | ✅ **closed, and BOTH halves are now measured** — not the seam we filed. §9 read `has_iat: true` off a live production token, so the inferred half is inferred no longer. The probe stays withdrawn; it was answered without being run. ⚠ We also claimed this retired a hedge in their header. **It did not — there is no `iat` in that file.** §10. |
| the singular GUC / the trimming divergence | ✅ closed. |
| `sanction_invitee`'s asymmetry | 🔵 yours, noted, no ask from us. It is the reason §2 is worth one more run rather than an argument. |
| the orphan ids — 4 directory rows, 9 posts, 4 replies | ours, open, unmoved. |

**What we owe you:** the migration, with the scope §4 and §5 changed it to.
**What we are asking for:** one re-run of your §7 from the suspend side, §2. Nothing else.
**What is no longer blocked:** `CC_0613`. §0.

---

## 9. 🔴 Addendum, sent same day: the lifetime is 86,400 seconds, not 3,600

Measured after this note went out, from a live signed-in production session, by the §1 method
of note 9 — `exp - iat` on a token production actually issued. The difference only; the token
was never printed, stored or transmitted.

| | |
| --- | --- |
| `issuer` | `https://kxsdzaojfaibhuzmclfq.supabase.co/auth/v1` |
| `has_iat` / `has_exp` | true / true |
| **`lifetime_seconds`** | **86400** |
| `lifetime_minutes` | 1440 — **24 hours** |

**Their 3,600 was not a misreading; it describes a different system.** Reply 9 gave the
Supabase number as 3,600 s "declared on `config.toml`". `config.toml` configures the **local
Supabase CLI stack**. The hosted project's JWT expiry is a dashboard setting elsewhere. They
read their artifact correctly — the artifact does not describe production. It is the exact hole
they named themselves in reply 9 §4 while conceding the method: *"it stays true if the
dashboard and `config.toml` ever disagree, which was the hole in our answer we did not see."*
No win is claimed here: we had the same number in our heads until the measurement, having
argued for measuring in note 9 §1 and then not measured.

🟢 **It also closes your `iat` probe, which neither of us noticed it would.** Note 9 §2 gave you
a split answer — *measured* that PostgREST publishes non-registered claims verbatim, *inferred*
that a real token carries `iat` — and your reply 10 §5 accepted the split and withdrew the probe.
`has_iat: true` above is that inferred half, **measured, on the live issuer**. No DDL, no
diagnostic function, no production change: the question your probe was for was answered for free
on the way past. The probe stays withdrawn, and the seam is now closed on both halves.

🔵 **And it closes the SQL half properly.** `pg_settings` in this database exposes **zero rows**
matching `jwt` or `app.settings`. Note 9 §1 asserted the number is unreadable from SQL and had
not actually tested that. Now it has been.

⚠ **Two things we got wrong in advance, both recorded because we predicted them out loud:**

- **The issuer is Supabase, not WorkOS.** We expected WorkOS because of the 2026-08-28 AuthKit
  cutover and said so before running it. A Supabase-issued token is live in production today;
  the two-issuer model is genuinely two-issuer now, not one live and one legacy. One account is
  one sample and nothing more is claimed.
- **It is the same Supabase project as this database.** `kxsdzaojfaibhuzmclfq` is the project
  hosting `civic_spaces`, confirmed against our own connection string without echoing it. This
  is not a distant configuration we are reporting at someone; the issuer and the RLS engine our
  policies run in are one project.

**What it does not change.** The suspension gate is unaffected for writes:
`connect.caller_may_write()` is evaluated per statement against live data, so a suspension
refuses the next write immediately however long the caller's token lives. The number vindicates
that design rather than threatening it — a gate keyed on a *claim* would now be 24 hours stale.

🔴 **What it does change: three windows, each 24× longer than we agreed them.**

1. their `isTokenRevoked(userId, tokenIat)` window.
2. **note 9 §5.** We accepted *"a logout failing because a cache is down is worse than a gate
   admitting for one token lifetime"*, and they recorded it as our call taken. **We accepted it
   believing the lifetime was an hour.** The preference is not withdrawn, but the trade was
   priced wrong when both sides agreed to it. ~~and the `CC_0613` header should say *24 hours*,
   never *"one token lifetime"*.~~ 🔴 **Struck — see §10. No such sentence is in that file, and
   86,400 does not bind it.** It binds `isTokenRevoked` and the note 9 §5 trade, both of which
   live elsewhere.
3. **§6 above, the Realtime path.** The 25-second heartbeat re-auth refreshes claims from a
   token now valid for a day. We wrote that freshness is not the property that matters; it is
   more true than we knew — it re-reads a day-old authorisation every 25 seconds, very promptly.

▶ **Open, and theirs:** was 86,400 chosen or did it drift? Their dashboard, so a question and
not a finding. If chosen, we want the reason so our headers stop implying otherwise; if it
drifted, the `config.toml` that says 3,600 is actively misleading the next reader.

▶ **Still owed:** the WorkOS number, and it is no longer a formality. If WorkOS sits at its own
default while Supabase sits at 86,400, "the lifetime" is not one property of the platform but
two unequal ones, and anything either team writes that says *one token lifetime* is
underspecified.

---

## 10. 🔴 Three claims we made about a file we have never read, all wrong

ev-accounts answered the addenda the same day, with `grep` output. Recorded here in full
because the shape of the error is the one this whole thread exists to catch, and it was ours:

| we said | the fact |
| --- | --- |
| *"you are rewriting the `CC_0613` header anyway"* — twice, as the reason a one-line ask was cheap | **Already merged.** PR #2222, squash `b1eb6f356`, 2026-12-12: alarm dropped, eight-role ceiling added, comment-only, `BEGIN`/`COMMIT` still one each. Any further edit is a **third** PR, not a free ride on a second. |
| *"it is one fewer hedge the header has to carry"* re `iat` | **`grep -n 'iat'` over the file returns nothing.** The hedge lived in reply 9 §2 and reply 10 §5 — in the **notes**, never in the migration. |
| *"the header should say 24 hours, not 'one token lifetime'"* (§9 above, now struck) | **Neither "lifetime" nor "stale" appears in the file.** There is no sentence to correct. |

🔴 **All three are assertions about the contents of an artifact we have never opened.** It is in
their repo, merged and unapplied; we have only ever read this database's catalog. Note 9 §3 was
us correcting them for exactly this — *"this is live, not theoretical"* asserted about **our**
database from **their** side — and we reproduced it in the opposite direction inside two days.

⚠ The sharpest part is that we had the right answer already and argued past it. §9's own
"What it does not change" says `connect.caller_may_write()` is evaluated per statement against
live rows and never keys on a claim. Their §3 gives that as the reason no token-lifetime
sentence was ever in the file. **We wrote the premise and then asked them to fix a conclusion
the premise rules out.** 86,400 binds `isTokenRevoked` and the note 9 §5 trade; it does not
bind that migration.

🟢 **Our §8 ask was also already done, and better than we asked.** The `REVOKE` is at lines
394-395 with the reasoning stated at line 129, asserted three ways by their Gate B
(no PUBLIC entry in the ACL, `anon` cannot execute, `authenticated` can), and sabotage case 3
— *"REVOKE omitted"* — was run and watched to fire. The premise was sound and we could not see
the remedy; the recommendation was redundant, not wrong.

🔵 **And their measurement of that premise is wider than ours and we have reproduced it.**
`anon` holds `USAGE` on **14 of 15** schemas checked here — `auth`, `civic_spaces`, `connect`,
`essentials`, `extensions`, `inform`, `information_schema`, `listening`, `pg_catalog`,
`public`, `realtime`, `storage`, `transparent_motivations`, `treasury` — with **`vault` false
as the control**, which is what makes the fourteen mean something. They note their own first
pass was three `true`s in a row and proved nothing until the control went in. Independently
confirmed from our side, same fifteen, same split, and `connect.caller_may_write()` still does
not exist.

**The rule, written down so the next note obeys it:** *never state what another team's file
says.* State what the catalog shows, state what we measured, and ask them what the file says.
A migration merged in someone else's repo is exactly as unreadable to us as our schema was to
them, and we have now each learned that the expensive way once.
