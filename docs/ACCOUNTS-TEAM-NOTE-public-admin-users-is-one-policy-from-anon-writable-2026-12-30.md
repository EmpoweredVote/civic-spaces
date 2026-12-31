# Note to ev-accounts — `public.admin_users` is one policy away from anon-writable

**From:** Civic Spaces
**Date:** 2026-12-30
**Not urgent. Not exploitable today.** Everything below is measured, and the table is shut right now. We are writing because of *what is holding it shut* and *how little has to change*.

**This is your table, not ours.** We read it once by hand in December and then deliberately decided not to read it at all — see §6. So this is not a request for access; it is the opposite.

---

## 1. The finding in three lines

- `public.admin_users` grants **SELECT, INSERT, UPDATE and DELETE to `anon`** — and the same four to `authenticated`.
- RLS is **enabled with zero policies**, and neither role holds `BYPASSRLS`. That — the *absence* of any policy — is the only thing keeping anon out.
- So the table is protected by something nobody wrote. Adding one permissive policy, for any reason, hands anon the admin list and the ability to edit it.

## 2. Measured today — it really is shut

Run as `anon` via `SET LOCAL ROLE`, inside a transaction we rolled back:

| | result |
|---|---|
| `SELECT count(*) FROM public.admin_users` | **0 rows visible** |
| `INSERT INTO public.admin_users …` | **raises** — *new row violates row-level security policy* |

Good. No action needed on the strength of today's behaviour alone.

## 3. What one permissive policy does — also measured, also rolled back

We added a single `FOR ALL TO anon USING (true) WITH CHECK (true)` policy in a transaction, ran four things as `anon`, and rolled the whole thing back:

| | result |
|---|---|
| `SELECT` | **3 rows** — the entire admin list, including which one is `super_admin` |
| `INSERT` with a **fabricated** user id | raises — `admin_users_user_id_fkey` |
| `INSERT` with a **real** user id (any live account, not already an admin) | **succeeded — `super_admin` count went 1 → 2** |
| `UPDATE public.admin_users SET super_admin = true WHERE NOT super_admin` | **succeeded — promoted 2 existing admins** |
| `DELETE FROM public.admin_users` | **succeeded — removed every admin row** |

⚠️ **We want to be precise about the foreign key, because it is the one thing that looks like a defence and is not.** `admin_users_user_id_fkey` stops an invented UUID. It does not stop anything else: the attacker supplies *any real account id* and gets a new super-admin, or skips insertion entirely and promotes an existing admin with an `UPDATE`, or deletes all of them. We would have overclaimed if we had written "one policy makes anon a super-admin" without checking — the FK made our first probe fail, which is why we ran the second.

## 4. 🔴 The failure mode here is silent for three verbs out of four

Worth knowing before anyone reasons about this table from an error log. With RLS on and no policy:

- **`INSERT` raises** — `WITH CHECK` has nothing to satisfy, so it errors loudly.
- **`SELECT`, `UPDATE` and `DELETE` do not raise.** They match zero rows and return success. `UPDATE … SET super_admin = true` reports **0 rows** and no error.

So the current protection produces *no signal at all* in three of the four cases, and a future policy that opened things up would also produce no signal — the same statements would simply start affecting rows. Nothing anywhere would report a change in posture. That is the part we find hard to live with, more than the grants themselves.

## 5. The systemic half: this is the default, not a one-off

```
pg_default_acl, schema public, object type r (tables), granted by supabase_admin:
  anon=arwdDxtm, authenticated=arwdDxtm, service_role=arwdDxtm, postgres=arwdDxtm
```

`arwdDxtm` is **every table privilege**. So every new table created in `public` arrives granted to `anon` and `authenticated` in full, and is protected only by whatever RLS someone remembers to add. `admin_users` is not special; it is the one where the consequence is worst.

We hit the same default on our side on 2026-11-02 — twelve views in `public` that `anon` held all seven privileges on, from the default rather than from any `GRANT` anyone wrote. We revoked them (`20261030000000_reconcile_public_views.sql`) and we still run `npm run check:grants` against the catalog rather than trusting the migrations, because **the migrations are not the grant surface; the catalog is.**

## 6. What we are *not* asking, and what we did on our side

We needed to know who the EV admins were exactly once, to seat the first Civic Spaces moderators. We decided **not** to read this table live, and our moderator seed selects on `display_name` instead:

> ⛔ An admin added UPSTREAM must never become a moderator HERE by arriving.

`check:write-access` **98** fails if our migration ever selects from `public.admin_users`. So you can revoke everything from `anon` and `authenticated` without breaking anything of ours — we are not a consumer, by choice. If that ever changes we will ask you for an interface rather than reach into the table.

## 7. What we would suggest, with the caveats that bit us

```sql
REVOKE ALL ON public.admin_users FROM anon;
REVOKE ALL ON public.admin_users FROM authenticated;
```

Two things we learned the hard way and would rather hand over than have you rediscover:

🔴 **A `REVOKE` that cannot revoke does not error.** It emits `NOTICE: no privileges could be revoked` and *succeeds*. Only the **grantor** or a superuser can take a grant back. We once reported a security fix as applied on the strength of "it did not raise"; it had done nothing.

🟢 **Here it will take, and we checked:** the grantor on all four privileges is `postgres`, not `supabase_admin`. We ran the revoke in a rolled-back transaction and read the privileges back in the same transaction:

```
before: anon SELECT=true  INSERT=true  UPDATE=true  DELETE=true
after : anon SELECT=false INSERT=false UPDATE=false DELETE=false
```

**Read it back with `has_table_privilege` in the same transaction** rather than trusting the statement. That is the only way to know.

## 8. One thing that is yours to judge, not ours

`ev_api` also holds all four privileges here — and `ev_api` has **`BYPASSRLS`**, so RLS has never protected this table from it at all. That is presumably deliberate, since your API is what administers admins. We mention it only because "RLS is holding it shut" is true of `anon` and `authenticated` and *not* true of `ev_api`, and a sentence that covers all three would be wrong.

## 9. Who to talk to

Reply in this repo as `ACCOUNTS-REPLY-…`, or to Chris directly. If your answer is "we know, and the grants are load-bearing for something we have not described here", that is a complete answer and we will drop it — we would just like it written down somewhere, because the next person to look at this table will find what we found and spend the same afternoon on it.
