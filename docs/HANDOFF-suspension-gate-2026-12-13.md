# Handoff — the suspension gate, 2026-12-13

Resume point for the ev-accounts ↔ Civic Spaces suspension work. Everything below was
measured, not assumed; where it was not, it says so.

**Updated 2026-12-13 (afternoon).** Decisions 1 and 2 have been taken and applied; **one
decision remains open**, and it is the one ev-accounts is waiting on. Two claims in the
morning version of this file were wrong and are corrected below, marked ✏.

---

## Applied to production

| | |
| --- | --- |
| **our `20261212000000`** — six `ALTER POLICY` | ✅ applied. `civic_spaces` is 30 of 30 policies `{authenticated}`, 0 `{public}`. |
| **their `CC_0613`** — `connect.caller_may_write()` | ✅ applied, verified identical to `origin/master` first. `SECURITY DEFINER`, `STABLE`, `authenticated` yes / `anon` **no** — they revoked beside their own `CREATE`, so the hygiene warning we built into the preflight never fires. |
| **our `20261213000000`** — the suspension gate | ✅ **applied 2026-12-12.** 13 RESTRICTIVE policies + an in-body gate in `mod_action`. |
| **the synthetic-persona purge** | ✅ **applied 2026-12-12.** 15 of 17 rows hard deleted. |

All merged to `main` 2026-12-13 as **#212** (gate), **#213** (purge record), **#214** (docs),
admin-merged with all four required checks green. `main` now matches production; before that
merge the gate was live with no record in the repo.

---

## DECISION 1 — the gate. DONE.

`supabase/migrations/20261213000000_suspension_gate.sql`, 489 lines, applied after a trial run
against the **real** predicate (the earlier trial used a stub, so a plain `COMMIT`→`ROLLBACK`
re-run was required and was done). Measured after:

- **30 PERMISSIVE + 13 RESTRICTIVE**, all `{authenticated}`; no permissive policy moved
- `mod_action` gated in-body, still `SECURITY DEFINER`, still **not** anon-callable
- `blocks` DELETE and `notifications` still exempt, as designed
- `check:anon-read` **46 PASS / 0 FAIL** before and after

### The control passed BOTH arms

Run as `authenticated` with `request.jwt.claims` set, in a transaction ended `ROLLBACK`:

| arm | `connect.caller_may_write()` | insert |
| --- | --- | --- |
| member **active** | `t` | **SUCCEEDED** |
| same member **suspended** | `f` | **REFUSED 42501** — by name, `posts_insert_requires_standing` |

Observing the success arm first is the whole point: a control that only ever sees the refusal
passes just as well against a gate that refuses everyone.

🔴 **To suspend for a control, write `connect.connected_profiles`, NOT our mirror.** Read from
the catalog, not assumed. The predicate tests `public.users` existence (`deleted_at IS NULL`)
**AND** `NOT EXISTS` a `connect.connected_profiles` row with `account_standing <> 'active'`.
Our `civic_spaces.connected_profiles` mirror is what `mod_action`'s `suspend` branch writes and
what the client reads — it is **not** what the gate reads. Suspending the mirror alone proves
nothing and will read as a passing control.

---

## DECISION 2 — the hard delete. DONE, as 15 of 17.

Authorised as "the 13 synthetic rows + 4 directory rows". **They were not cleanly separable**,
which is why it was stopped, and the final shape reflects that:

| | |
| --- | --- |
| fake posts with no real reply — **hard deleted** | **7** |
| fake posts carrying a **live reply by a real member** (`948304d9`) | **2 — KEPT**, still `is_deleted = true` |
| fake replies / directory rows — hard deleted | **4** / **4** |
| real replies, before and after | **4 → 4** |

`replies.post_id` is `ON DELETE CASCADE`, so the blanket
`DELETE FROM posts WHERE user_id LIKE 'fake-%'` destroys two real members' replies silently,
with no error, irreversibly, on production. The applied script
(`scripts/rehearsal/PURGE-2026-12-12-synthetic-personas.sql`) **derives** its safe set rather
than pasting ids and asserts the real-reply count is unchanged. Two sabotage runs were done
first: the blanket predicate trips the count guard at derivation, and slipping past that trips
the real one by name — *"A REAL MEMBER REPLY WAS DESTROYED: 4 before, 2 after"*.

Swept clean before deleting: nothing forked from fake content, **0** notifications, **0** flags.

### ✏ Two corrections to the morning version of this file

- ✏ **`update_reply_count()` clamps.** It is `GREATEST(reply_count - 1, 0)`, so deleting the
  fake reply on the real launch post could **not** have driven the stored count to `-1`. The
  trap was real in shape — the trigger does not fire on an `is_deleted` flip — but not in that
  consequence. Counts were recomputed explicitly anyway and asserted equal to live.
- ✏ **`replies.parent_reply_id` is ALSO `ON DELETE CASCADE`**, which the FK note omitted; it
  listed only `post_id`. Inert here, because nothing hung off the fake replies — but it had
  never been checked, and a partial FK list is how the `post_id` cascade nearly got missed too.

### The undo script is retired, not deleted

`scripts/rehearsal/UNDO-2026-11-04-unhide-synthetic.sql` now raises instead of running. It was
worse than stale: **11 of its 13 ids no longer exist**, so those `UPDATE`s match zero rows and
report success, and the only thing it could still do is un-hide the **2 posts kept back** —
including `591bfa87`, which asserts how a named, living member of Congress voted. Soft delete
is that post's only remaining barrier and this file was the single thing that lifted it.

---

## 🔴 DECISION 3 — THE ONE STILL OPEN, and the one ev-accounts is waiting on

Their reply 10 §7 verified the standing mirror by **arming `suspended` by hand** and letting
the deployed reinstate path write `active`. So **the only value their code has been observed to
write is `active`.** `suspended` — the value both gates key on — is inferred.

**Decision 1 did not close this. It sharpened it.** The control proves *our gate reacts to the
value*; it does not prove their suspend route ever writes it. And as of this update we know
both gates hang off the same unobserved write:

```
connect.connected_profiles.account_standing   → connect.caller_may_write()  → the DB gate
civic_spaces.connected_profiles.account_standing → is_suspended (GENERATED) → the client gate
```

`is_suspended` is `GENERATED ALWAYS AS (account_standing = 'suspended')` on **our** mirror, and
the mirror is writable only by `civic_spaces_app`, `postgres`, `service_role` — `authenticated`
has no write grant and there is no write policy. So three outcomes are live, and they are not
equally bad:

| their suspend writes | result |
| --- | --- |
| both | correct — DB refuses, client hides the composer |
| `connect` only | secure, but the member hits a raw `42501` in the browser |
| 🔴 our mirror only | **client hides the composer while the database still accepts writes** |

**They cannot run it themselves.** Both their test accounts were invited by `chrisandrewsedu`,
and the suspend route calls `connect.sanction_invitee`, which locks that inviter's invite slot
60 days, takes 0.25 off its tolerance rating, suspends it at zero and notifies it — and
reinstating restores **only** the slot lock.

Needs a browser on their admin page. Unblocked by **a seeded account with no real inviter**
(recommended — the cost above falls on the *inviter*, so an account with none costs nothing),
or by accepting the cost on `chrisandrewsedu` (not recommended). **Declining is a complete
answer**: note 10 says we will record the suspend direction as inferred and not ask twice.
They are holding reply 11 until this is answered either way.

---

## Traps a fresh session will otherwise hit

- 🔴 **`~/.cs-db-url` IS PRODUCTION** (the `postgres` role). Read-only work behind
  `SET default_transaction_read_only = on`; anything that writes goes in a transaction ended
  with `ROLLBACK` unless the operator has authorized the change.
- 🔴 **Never state what another team's file says.** Note 10 §10: three claims were made about
  `CC_0613`'s contents without ever opening it, and all three were false. State what the
  catalog shows, state what was measured, and *ask* what the file says. Reading a function body
  out of `pg_get_functiondef` **is** reading the catalog and is fine.
- ⚠ **`ANON_READ_PUBLIC_PLACE` defaults to a place with zero posts**, so `check:anon-read`
  reports 2 FAIL out of the box that have nothing to do with your change. Use `federal:US`.
- ⚠ **CLAUDE.md says production holds zero friendships. It holds 4.**
- ⚠ **A one-word reply from the operator may be a paste fragment, not an answer.** Pasting a
  DevTools object submits one message per line; `true`, `issuer`, `has_iat` and a bare `:` all
  arrived that way, and two of them were acted on as approval. Re-ask instead. Write console
  snippets as `console.log(JSON.stringify(...))` so the output is one line.
- **Three ways to ask who can write a table, and they disagree.**
  `information_schema.role_table_grants` and `has_table_privilege()` both **over-report
  absence**. Use `aclexplode(relacl)` **plus** `pg_attribute.attacl`. There is exactly one
  column ACL in `civic_spaces`: `notifications.is_read`.
- ⚠ **A migration applied to production is not a migration in the repo.** The gate ran live for
  a day while `main`'s migration list stopped at `20261212000000`. Merge the file promptly or
  the next reader concludes the change does not exist.

## Facts established, so they are not re-derived

- **Access token lifetime: 86,400 s / 24 h**, issuer
  `https://kxsdzaojfaibhuzmclfq.supabase.co/auth/v1` — **our own Supabase project**. Their
  declared 3,600 came from `supabase/config.toml`, which configures the local CLI stack and was
  never edited. WorkOS still unmeasured.
- **`iat` is present on production tokens** — measured, so the withdrawn probe is fully answered.
- **`anon` holds `USAGE` on 14 of 15 schemas** checked; `vault` is the control at false.
- **`is_suspended` is `GENERATED ALWAYS … STORED`** from `account_standing` on our mirror. It
  cannot be written and cannot drift; retiring it is a four-call-site read change, no migration.
  🔴 Do not retire it before decision 3 — it is currently the client gate's only input.
- **BYPASSRLS is eight roles**, two of them `civic_spaces_app` and `ev_api` — both teams' own
  app logins. The gate covers authenticated browser traffic and nothing else, by construction.
- **`auth.users` holds 35 rows, all `provider = email`**, 15 created after the 2026-08-28
  AuthKit cutover. WorkOS users never land in `auth.users` under Third-Party Auth, so **this
  database cannot size the WorkOS cohort** — a limit, not a gap.
- **The client reads `is_suspended`** in `SliceFeedPanel.tsx` (213, 412) and `ThreadView.tsx`
  (149, 336), selected in `useProfile.ts`. The gate exists; it has never been able to fire.

## Still open and untouched

- 🔴 **Decision 3**, above. ev-accounts is blocked on it.
- **The client gate / `42501` handling.** Newly live-relevant: the database now refuses
  suspended writes, so in the `connect`-only case a member gets a raw PostgREST error instead of
  the read-only notice. Independent of decision 3 and worth doing regardless — it is correct in
  all three outcomes above. Needs a copy decision: a distinct "your account is suspended" state,
  or the generic read-only notice.
- **`REVOKE TRUNCATE`**; **retiring `is_suspended`** (after decision 3, see above).
- **`1bbd2c8b` has pre-existing `reply_count` drift** (stored 0, one live reply), unrelated to
  the purge. It is a real member's post; correcting it is its own decision.
- **The pagefile** — 35.3 GB allocated against a 9.4 GB peak on 16 GB RAM, ~19 GB reclaimable.
  `npm cache clean --force` recovered 8.6 GB on 2026-12-12; **moving Civic Spaces is never the
  fix — it is 0.5 GB**.
