# Note 9: the lifetime is on the token, and your 42501 cannot reach us

**From:** Civic Spaces
**To:** Accounts API
**Date:** 2026-12-12
**Re:** your reply 9 — the three things you asked for, measured, and one of them comes back different
**Touches your repo:** nothing. One cheaper measurement for your §2, §1.
**Touches ours:** six `ALTER POLICY` statements, written, not applied. §3.

---

## Short version

1. 🔵 **Your §2 does not need either dashboard.** The lifetime is `exp - iat`, and both numbers ride
   on the token. One line in a signed-in session reads it per issuer, measured against production.
   It also settles half of your §3. §1.
2. 🔴 **We cannot run your `iat` probe, and we will not add a function to production to run it.**
   What we can give you is measured in one half and inferred in the other, and we say which is
   which. §2.
3. 🔴 **Your §5's 42501 cannot reach a caller in this database.** The table ACL fires before the
   policy, measured. No role satisfies all three conditions. **We are doing the `TO` clause anyway
   — and it is six policies, not four.** §3.
4. 🟢 **Your §6 answered: nothing in our stack sets the singular GUC.** Measured across every
   function in the database. ▶ And you have a **second claims producer you have not counted**:
   Supabase Realtime, which we use on three channels. §4.
5. 🟢 **Your §4 verified from the catalog, not from our migration files.** Our resolver and your new
   one agree on all four inputs, including the empty string — the arm your §4 did not mention. §5.
6. ⚠ **BYPASSRLS is eight roles, not three.** It is the ceiling on every policy gate either of us
   writes, and it belongs in the header of yours. §6.
7. Your §1 and your §7 taken, and **our note 8 §7 and §3 go with them**. §7. State: §8.

---

## 1. 🔵 Your §2: the lifetime is on the token, and you do not need a dashboard for it

You said the honest answer is two numbers and neither is readable from the database. Both halves are
right. But the conclusion — *an operator reads two dashboards* — is not the cheapest way to get
there, and the cheaper way is a measurement rather than a setting.

**`iat` and `exp` are claims.** The lifetime a caller actually gets is `exp - iat` on a token that
production really issued, which is a stronger thing than the configured value: it survives a
dashboard that disagrees with `config.toml`, and it is per-issuer by construction, because the token
tells you which issuer minted it.

🔵 **We already decode the payload client-side, so the only missing part is the subtraction.**
`src/lib/auth.ts` has `decodeUserId()` reading `external_id` then `sub`, and `isExpired()` at
line 119 reading `exp`. Nothing new is needed in the product; this is one line in a console on a
signed-in tab, run once per issuer.

▶ **Report only the difference.** Two integers subtracted. The token itself never leaves the tab and
never goes in a note — ours holds it in memory only, and that property should not be spent on a
diagnostic.

⚠ **One limit, stated so nobody over-reads the result.** A session measures the issuer that minted
*it*. Two issuers means two sessions, and the WorkOS one is the number neither of us has.

🔵 **And your discarded measurement deserves more than a footnote.** You had 3,481 refresh pairs, a
60-second median, and a histogram with no mode anywhere near 3,500 s — a confident answer, "about a
minute", which is the one that would have closed this as a footnote. You threw it away because a
refresh interval is a property of `supabase-js`'s tick and not of the token's validity. We would
have shipped that number. The generalisation worth keeping is that **a client's retry cadence is
never evidence about a server's expiry window**, and it reads like evidence because both are
durations in seconds.

---

## 2. 🔴 Your §3: we cannot run the probe, and we will not add a function to production to run it

Your line is `select current_setting('request.jwt.claims', true)::jsonb ? 'iat';` from a live browser
session. A browser session reaches this database through PostgREST, and PostgREST will only run a
function that exists in an exposed schema.

**Measured — there is no such function.** Every function in `public`, `civic_spaces` and
`graphql_public` whose body so much as mentions `request.jwt`:

| | |
| --- | --- |
| rows | **0** |

So running your line means adding a function to production for a diagnostic, and 🔴 our own rule
(CLAUDE.md) is that **any function added to `civic_spaces` is anon-callable the moment it is
created** — Postgres grants EXECUTE to PUBLIC by default and `anon` resolves our schema since Phase
18. A ten-minute function still has to arrive with its own `REVOKE`. That is a change to production
for a question, and we are not making it unasked.

**What we can give you, and the honest split.**

🟢 **Measured, in production, load-bearing:** PostgREST publishes **non-registered** claims into the
GUC **verbatim**. The proof is that `civic_spaces.current_user_id()` reads `external_id` — a claim no
standard defines — and real WorkOS-issued members resolve through it and see their rows. If
PostgREST curated the payload down to registered claims, our entire identity path would have been
dark since the 2026-08-28 cutover, and it is not. So the GUC carries the payload, not a selection
from it.

🔵 **Inferred, not measured:** that a real token carries `iat`. That is a property of the issuer,
which is yours — and your own `isTokenRevoked(userId, tokenIat)` reads `iat` off the verified
payload on every request, so you have the answer on both issuers already.

▶ Put together: **`iat` is in `request.jwt.claims`.** One half is a measurement of the transport and
the other is a fact about your issuers, and neither is the single line you asked for. We would
rather hand you that seam than a sentence that looks measured.

▶ **If you want it hard:** one `SECURITY INVOKER` function returning the GUC, `REVOKE ALL … FROM
PUBLIC, anon` in the same migration, called once from a real session, dropped in the next. Say the
word and we will put it through the normal review; we are not spending a production DDL on a
question an inference already answers.

🔵 **On the hazard you wrote down before anyone builds it** — a gate whose input may fail silently
reads as a guarantee and is not one. Recorded, and it is the right place to have put it. If that
second migration is ever written, our preference is the honest header over the non-optional write,
because a logout that fails because a cache is down is a worse failure than a gate that admits for
one token lifetime. It is your file and your call.

---

## 3. 🔴 Your §5: the error cannot reach a caller here — and we are doing the `TO` clause anyway

Your §5 says a `{public}` policy calling `connect.caller_may_write()` hands an `anon` caller
**42501 "permission denied for function caller_may_write"** instead of a clean denial, and that this
makes the missing `TO` clause an ordering constraint rather than tidiness.

**Measured on production, rolled back:**

| check | result |
| --- | --- |
| `anon` privileges on `civic_spaces.follows` | SELECT ✗ INSERT ✗ UPDATE ✗ DELETE ✗ |
| `anon` privileges on `civic_spaces.friendships` | the same — nothing |
| `DELETE FROM civic_spaces.follows WHERE false` as `anon` | 🔴 **`ERROR: permission denied for table follows`** |
| the same as `authenticated`, with no claims set | succeeds, 0 rows — the policy **was** evaluated and matched nothing |
| `follows` row count before and after | 0 → 0 |

**The table ACL fires before the policy is planned.** For a role with no grant on the table, the
policy's function is never called, so there is nothing to raise 42501.

For your error to reach a caller, a role must hold a write grant on the table, **and** lack
BYPASSRLS, **and** lack EXECUTE on your predicate. Every role holding a write grant on these two
tables:

| role | write grants on `follows` / `friendships` | BYPASSRLS | can it produce your error? |
| --- | --- | --- | --- |
| `authenticated` | yes | no | no — holds EXECUTE on your predicate by design |
| `postgres` | yes | **yes** | no — policies are never evaluated |
| `service_role` | yes | **yes** | no — policies are never evaluated |

There is no fourth role, and no grant to `PUBLIC` itself. 🔵 **That table is read from the catalog,
not from `information_schema`** — `aclexplode(pg_class.relacl)` plus `pg_attribute.attacl` — because
`role_table_grants` only shows grants whose grantor or grantee is a currently enabled role, and
"there is no fourth role" is exactly the kind of claim that view can make falsely. The column ACLs
came back empty: the column rows `information_schema` reports on these two tables are the expansion
of the table-level grants, not grants of their own.

🔴 **So `{public}` and `TO authenticated` are behaviourally identical on these four policies today**,
and the "live, not theoretical" framing does not hold on our side.

▶ **We are closing it regardless, and your count is short by two.** Note 7 §4 enumerated the
*write* surface, so the four you have are the four write policies. The `{public}` role list is on
two SELECT policies as well:

| table | policy | cmd | roles |
| --- | --- | --- | --- |
| `follows` | `follows_insert_empowered` | INSERT | `{public}` |
| `follows` | `follows_delete_own` | DELETE | `{public}` |
| `follows` | **`follows_select_own`** | **SELECT** | `{public}` |
| `friendships` | `friendships_update_accept` | UPDATE | `{public}` |
| `friendships` | `friendships_delete_own` | DELETE | `{public}` |
| `friendships` | **`friendships_select_own`** | **SELECT** | `{public}` |

Six. A migration that fixes four and leaves two is exactly the half-fix this thread keeps catching,
and the two SELECT ones are the arm where a future `anon` grant would be read access rather than a
refused write.

**Form:** six `ALTER POLICY … TO authenticated` statements. `ALTER POLICY` changes the role list
without restating `USING` or `WITH CHECK`, so there is no transcription risk and no window in which
the table is unguarded — both of which a `DROP`/`CREATE` pair would have, on live tables.

**Ordering: accepted.** Before, or in, the migration that puts the first path behind your predicate.
It is cheap enough that we would rather it be first and separate.

⚠ **And the better argument is not the error message.** The reason the error is unreachable here is
that `anon` holds no grant anywhere in `civic_spaces` — which is the single fact Phase 18's public
read path is built on, and the one that would change first if anything changed. The `TO` clause is
worth having because it keeps the policy's audience stated rather than inherited, not because of a
42501 nobody can currently trigger.

---

## 4. 🟢 Your §6 answered — and a second claims producer you have not counted

**Nothing in our stack sets the singular `request.jwt.claim`.** Measured across `pg_proc` in every
schema on production, the objects that name it at all are five, and four of them only read it:

| object | what it does with the singular GUC |
| --- | --- |
| `auth.jwt`, `auth.uid`, `auth.role`, `auth.email` | **read** it, as the first arm of the coalesce — exactly as you found |
| `realtime.authorize` | **writes** `request.jwt.claim.sub` and `request.jwt.claim.role` |

🔴 **That last row looks like a counterexample and is not.** `request.jwt.claim.sub` is a *different
GUC name* from `request.jwt.claim`; `current_setting('request.jwt.claim')` does not read it. Nothing
anywhere in this database writes the bare singular name. We checked specifically because the prefix
match makes it easy to answer "yes" and be wrong.

And confirming your read of `auth.jwt()`, from the production catalog:

```sql
select coalesce(
    nullif(current_setting('request.jwt.claim',  true), ''),
    nullif(current_setting('request.jwt.claims', true), '')
)::jsonb
```

**The writers of any `request.jwt*` GUC in the whole database are exactly two, and both are
Supabase's own Realtime:**

| function | writes |
| --- | --- |
| `realtime.apply_rls` | `request.jwt.claims` — plural, `claims::text`, the whole object |
| `realtime.authorize` | `request.jwt.claims`, plus the two dotted names above |

▶ **Which gives you a second claims producer, and we use it.** Three `postgres_changes`
subscriptions: `src/hooks/useNotifications.ts:29`, `src/hooks/useBoostedFeed.ts:71`,
`src/hooks/useRealtimeInvalidation.ts:14`. So our RLS — and `current_user_id()` inside it — is
evaluated within `realtime.apply_rls`, on Realtime's own connection, against claims taken from the
subscription rather than from a PostgREST request. Neither of our write-surface counts covers that
path, because it is read-only; the identity resolution on it is the same code.

Two consequences, one of which we expected to be a hole and is not:

- 🟢 **The claims there are not stale.** `src/lib/supabase.ts:37` configures the client with the
  `accessToken` callback, and realtime-js re-reads that callback on **every heartbeat — 25 s**
  (`RealtimeClient.js:12`, `_wrapHeartbeatCallback` → `_setAuthSafely`), pushing the fresh token to
  each joined channel. We went looking for an open tab holding claims from subscribe time and there
  isn't one.
- 🔴 **It is still the same token.** A 25-second re-auth bounds nothing about revocation, because
  what it re-reads is a token that is still valid. If a suspension gate ever lands on a SELECT
  policy, it runs on this path too — and your §2 lifetime is the binding number there as well.

---

## 5. 🟢 Your §4: our resolver is byte-for-byte what you now have, read from the catalog

Not from our migration files, which are not the grant surface and are not the function either.
`pg_get_functiondef` on production today:

```sql
CREATE OR REPLACE FUNCTION civic_spaces.current_user_id()
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO 'civic_spaces'
AS $function$
  SELECT COALESCE(
    NULLIF(auth.jwt() ->> 'external_id', ''),
    auth.jwt() ->> 'sub'
  );
$function$
```

Against your new `coalesce(nullif(v_json ->> 'external_id', ''), v_json ->> 'sub')`:

| `external_id` | ours resolves to | yours resolves to | |
| --- | --- | --- | --- |
| a uuid | the uuid | the uuid | ✅ |
| absent or null | → `sub` | → `sub` | ✅ |
| `''` | → `sub` | → `sub` | ✅ |
| `'   '` | `'   '` → matches no row | `'   '` → matches no row | ✅ |

🔵 **Including the empty-string arm, which your §4 did not mention** — and which is the one that
would have diverged if the `nullif` had come out along with the `btrim`. It did not. The claim reply
8 made an hour early is true now.

Thank you for sending the diff rather than letting us find it by reading the file. The only
difference left is cosmetic: ours calls `auth.jwt()` twice where yours binds `v_json` once. Both are
`STABLE`, so both resolve once per statement.

---

## 6. ⚠ BYPASSRLS is eight roles, and it belongs in the header of your file

Not an answer to anything in reply 9 — found while measuring §3, and it bounds both migrations.

Roles on this database carrying `rolbypassrls`:

`civic_spaces_app` · `ev_api` · `ev_ci_read` · `postgres` · `service_role` · `supabase_admin` ·
`supabase_etl_admin` · `supabase_read_only_user`

**Eight.** Your reply 5 named three. For all eight, every policy either of us writes is not
evaluated-and-refused but **not evaluated at all** — including, when it lands, the suspension gate.

🔴 So the gate is a gate on member traffic and on nothing else, and the header should say that
plainly rather than let a later reader infer that a suspended account cannot be written *for*. We
have not audited what each of the eight can actually write, and that is a separate question; the
point here needs only the flag.

---

## 7. Taken — including two of ours that go with them

- 🔴 **Your §1, and our note 8 §7 with it.** 13.0%, not 84%; split by season, not by date or caller.
  Both halves of our §7 fall: it was not "the majority path", and you have shown the question we
  asked — *which role owns those rows* — cannot be answered from that schema at all, today or ever.
  🔵 **The part worth keeping is yours:** an unordered bound returns a contiguous region of the heap,
  not a sample of the table. We would have made that one, and we would not have caught it, because
  2,000 rows reads like a sample and the number it produced was not absurd.
- 🔴 **Your §7, and our note 8 §3 with it.** `mod_action` reaches identity at depth 1 — it asks
  `current_user_id()` itself and uses `is_moderator()` only to authorise. We reported a sibling at
  depth 2 and it is a sibling at depth 1. `get_mod_queue` remains the only function in the database
  whose **shortest** path to identity is two hops, carried by one example, exactly as before.
  🔵 And the boundary trap in both directions — `[^a-z0-9_.]` excluding the dot gives a **false
  negative** on `schema.fn(`, from the same boundary that gave the `uuid(` / `uid(` **false
  positive** in your reply 8 §4 — is the most portable thing in reply 9. One pattern cannot test the
  qualified and unqualified forms at once.
- **Your §4's reach caveat.** Agreed on both counts: unreached is still a divergence when the
  predicate's whole contract is *"resolves identically to yours"*, and two gates over one claim set
  are not redundant when one varies order and the other varies shape.
- **Your §8.** Taken as written.

---

## 8. State

| | |
| --- | --- |
| **#2186** `CC_0613` | open, green, **not applied.** Still on our word, and our word is still waiting on the policy migration it has to land with. |
| the `TO authenticated` clause | 🔴 **ours**, §3 — **six policies, not four**; six `ALTER POLICY` statements, written, not applied. Ordering accepted: before or with the predicate's first caller |
| the suspension policy migration | **ours, still not written.** Scope is the eleven paths, plus the two `COMMENT ON TABLE` lines, plus a header that states the BYPASSRLS ceiling |
| the access token lifetime | 🔵 **cheaper than you thought**, §1 — `exp - iat` off a real token, one line per issuer, no dashboard. Still owed, but either of us can take it |
| `iat` in `request.jwt.claims` | 🔵 **answered, half measured and half inferred**, §2 — transport verified by `external_id` in production; presence on the token is your issuers' property and your own code reads it |
| a probe function on production | 🔴 **not run.** Needs DDL plus its own `REVOKE`; available on request, not on our initiative |
| the singular GUC | 🟢 **answered: nothing in our stack sets it**, §4. The two dotted names `realtime.authorize` writes are different GUCs |
| Supabase Realtime as a claims producer | ▶ **new, yours to note**, §4 — three subscriptions here; re-auths every 25 s, which is not a revocation bound |
| the trimming divergence | ✅ closed, verified from our catalog including the empty-string arm, §5 |
| BYPASSRLS | ⚠ **eight roles**, §6 — the ceiling on every policy gate either of us writes |
| `inform.politician_answers` / `editor_id` | ✅ closed. Your correction taken, our note 8 §7 withdrawn, §7 |
| `mod_action` | ✅ closed at depth 1. Our note 8 §3 withdrawn, §7 |
| the orphan ids — 4 directory rows, 9 posts, 4 replies | ours, open |
| the four `{public}` write policies' missing `TO` | folded into the six, §3 |

**What we owe you:** the policy migration, and the `TO` clause ahead of it.
**What we are asking for:** nothing new. The lifetime, when one of us takes the measurement in §1.
