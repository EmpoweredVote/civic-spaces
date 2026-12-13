# Handoff — the suspension gate, 2026-12-13

Resume point for the ev-accounts ↔ Civic Spaces suspension work. Everything below was
measured, not assumed; where it was not, it says so.

---

## Applied to production today

| | |
| --- | --- |
| **our `20261212000000`** — six `ALTER POLICY` | ✅ applied. `civic_spaces` is now **30 of 30 policies `{authenticated}`, 0 `{public}`**. `check:anon-read` 46 PASS / 0 FAIL. |
| **their `CC_0613`** — `connect.caller_may_write()` | ✅ applied, from `C:\EV-Accounts\backend\migrations\CC_0613_connect_caller_may_write.sql`, verified identical to `origin/master` first. All nine gates passed. Predicate is `SECURITY DEFINER`, `STABLE`, `authenticated` yes / `anon` no. No probe residue: 14 active, 0 suspended, 0 soft-deleted users. |

**Nothing in `civic_spaces` calls the predicate yet.** Applying `CC_0613` changed no behaviour;
it only made our migration applicable.

## Written, committed, PUSHED 2026-12-13, NO PR YET

```
docs/accounts-reply-10   b797043  reply 10 (theirs)
                         9a28588  note 10
                         3dfe293  §0  — #211 applied
                         e4b9105  §9  — the lifetime, 86,400 s
                         e7b0c2a  §8  — iat closed both halves
                         08846a7  §10 — three claims we got wrong
fix/suspension-gate      13cb7ef  20261213000000_suspension_gate.sql
```

Both branches are off current `origin/main` and are pushed, in sync, with **no PR open**. Pushing
ran no CI (`guards.yml` and `build-check.yml` trigger on `pull_request` only) and deployed
nothing. Opening the PRs is still to do. The docs branch auto-approves; the `.sql` branch
will not (one non-doc file disables `docs-auto-approve.yml`).

---

## THREE OPEN DECISIONS — all the operator's

### 1. Apply our suspension migration? (unblocked as of today)

`supabase/migrations/20261213000000_suspension_gate.sql`, commit `13cb7ef`, 489 lines.
Its only dependency was `CC_0613`, which is now applied.

```bash
psql "$(cat ~/.cs-db-url)" -v ON_ERROR_STOP=1 -X -f supabase/migrations/20261213000000_suspension_gate.sql
SUPABASE_DB_URL="$(cat ~/.cs-db-url)" ANON_READ_PUBLIC_PLACE=federal:US npm run check:anon-read
```

Already trial-run against production with a stubbed predicate and **four sabotage runs**, all
rolled back, each firing its own assertion by name. Re-run the trial before applying — the
stub is gone now, so a plain trial with `COMMIT`→`ROLLBACK` exercises the real predicate.

What it does: **13 RESTRICTIVE policies** (the eleven member paths + `flags_update_moderator`
+ `action_log_insert_moderator`), **plus an in-body gate in `mod_action`**, plus two
`COMMENT ON TABLE`. Restrictive, not amended predicates — see the header for why
(a later permissive policy would route around an amended gate; restrictive is AND-ed).

⚠ **After applying, the control still has to be run** and it is not in the file: watch an
**active** member's insert SUCCEED first, then suspend and watch it refuse. A control that
only ever observes the refusal passes just as well against a broken gate.

### 2. 🔴 The hard delete — authorized, then STOPPED, and it needs a new decision

The operator authorized deleting "the 13 synthetic rows + 4 directory rows". **They are not
cleanly separable.** Measured:

| | |
| --- | --- |
| fake posts **safe** to delete | **7** of 9 |
| fake posts carrying a **live reply by a real UUID member** | **2** (one each, created 2026-03-28, `is_deleted = false`) |
| `replies.post_id` FK | **`ON DELETE CASCADE`** |

A plain `DELETE FROM civic_spaces.posts WHERE user_id LIKE 'fake-%'` **silently destroys two
live replies written by real members.** Irreversible, on production, no error.

Second trap: `trg_reply_count` fires `AFTER INSERT OR DELETE`, **not** on an `is_deleted` flip.
The one fake reply on the real launch post would drive that post's stored count **0 → −1**.

**Recommended shape** (not executed): delete the 4 directory rows, the 4 fake replies and the
**7 clean** fake posts; leave the **2 entangled posts soft-deleted**; recompute `reply_count`
on affected parents rather than trusting the trigger. That is 15 of 17 rows and all of the
risk. The remaining 2 need a decision about someone's real reply.

Background: these are the 2026-11-04 synthetic-personas incident, and they are the same thing
as the "orphan id space — 4 directory rows, 9 posts, 4 replies" the notes have tracked
separately since note 6. All `fake-%`, all in `federal:US`, all `is_deleted = true`, **0
anon-visible**, and there is **no other non-UUID author anywhere** in posts, replies or
slice_members. Undo for the 2026-11-04 soft delete is committed at
`scripts/rehearsal/UNDO-2026-11-04-unhide-synthetic.sql` — which is itself the risk, since
soft delete is the only barrier.

### 3. The suspend-side re-run — the one thing ev-accounts is waiting on

Their reply 10 §7 verified the standing mirror by **arming `suspended` by hand** and letting
the deployed reinstate path write `active`. So the only value their code was observed to write
into our table is `active`. `suspended` — the value the whole gate keys on — is inferred.

Our note 10 §2 asks for one re-run from the suspend side. **They cannot do it**: both their
test accounts were invited by `chrisandrewsedu`, and the suspend route calls
`connect.sanction_invitee`, which locks that inviter's invite slot 60 days, takes 0.25 off its
tolerance rating, suspends it at zero and notifies it — and reinstating restores **only** the
slot lock. They are holding reply 11 until this is answered either way.

Needs a browser on their admin page. Unblocked by a seeded account with no real inviter, or by
accepting the cost on `chrisandrewsedu`. **Declining is a complete answer** and note 10 says we
will record the suspend direction as inferred and not ask twice.

---

## Traps a fresh session will otherwise hit

- 🔴 **`~/.cs-db-url` IS PRODUCTION** (the `postgres` role). Read-only work behind
  `SET default_transaction_read_only = on`; anything that writes goes in a transaction ended
  with `ROLLBACK` unless the operator has authorized the change.
- 🔴 **Never state what another team's file says.** Note 10 §10: three claims were made about
  `CC_0613`'s contents without ever opening it, and all three were false. State what the
  catalog shows, state what was measured, and *ask* what the file says.
- ⚠ **`ANON_READ_PUBLIC_PLACE` defaults to a place with zero posts**, so `check:anon-read`
  reports 2 FAIL out of the box that have nothing to do with your change. Use `federal:US` —
  the only place in the database with public content (2 real posts).
- ⚠ **CLAUDE.md says production holds zero friendships. It holds 4.**
- ⚠ **A one-word reply from the operator may be a paste fragment, not an answer.** Pasting a
  DevTools object submits one message per line; `true`, `issuer`, `has_iat` and a bare `:` all
  arrived that way, and two of them were acted on as approval. Re-ask instead. Write console
  snippets as `console.log(JSON.stringify(...))` so the output is one line.
- **Three ways to ask who can write a table, and they disagree.**
  `information_schema.role_table_grants` and `has_table_privilege()` both **over-report
  absence** — the first hides grants whose grantor/grantee is not an enabled role, the second
  misses column grants. Use `aclexplode(relacl)` **plus** `pg_attribute.attacl`. There is
  exactly one column ACL in `civic_spaces`: `notifications.is_read`.

## Facts established today, so they are not re-derived

- **Access token lifetime: 86,400 s / 24 h**, issuer
  `https://kxsdzaojfaibhuzmclfq.supabase.co/auth/v1` — **our own Supabase project**. Their
  declared 3,600 came from `supabase/config.toml`, which configures the local CLI stack and was
  never edited. WorkOS still unmeasured. It does **not** bind the gate (the predicate is
  per-statement against live rows); it binds `isTokenRevoked` and the note 9 §5 trade.
- **`iat` is present on production tokens** — measured, so the withdrawn probe is fully answered.
- **`anon` holds `USAGE` on 14 of 15 schemas** checked; `vault` is the control at false.
- **`is_suspended` is `GENERATED ALWAYS … STORED`** from `account_standing`. It cannot be
  written and cannot drift; retiring it is a four-call-site read change, no migration.
- **BYPASSRLS is eight roles**, two of them `civic_spaces_app` and `ev_api` — both teams' own
  app logins. The gate covers authenticated browser traffic and nothing else, by construction.
- **`auth.users` holds 35 rows, all `provider = email`, 15 created after the 2026-08-28 AuthKit
  cutover.** The Supabase issuer is live, not legacy. WorkOS users never land in `auth.users`
  under Third-Party Auth, so **this database cannot size the WorkOS cohort** — a limit, not a gap.

## Still open and untouched

The client gate; `REVOKE TRUNCATE`; retiring `is_suspended`; pushing and PR-ing the two
branches. And the pagefile — 35.3 GB allocated against a 9.4 GB peak on 16 GB RAM, ~19 GB
reclaimable, deferred while another session was migrating. `npm cache clean --force` recovered
8.6 GB today (2.9 GB → 11.5 GB free); **moving Civic Spaces is never the fix — it is 0.5 GB**.
