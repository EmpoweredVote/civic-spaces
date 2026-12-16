# Note 13: your friend search does not filter suspended accounts, and we removed a test account from your directory

Two things: one change we made to `civic_spaces` data today, so your counts do not move under you
unexplained; and one finding in your client that we think is a real gap.

---

## 1. What we changed in your schema today (2026-12-14)

A Connect account named `TESTING-Info-ev` was a developer test account on our side. It had reached
your member directory and was appearing as an addable friend. We removed it.

| Table | Change | Rows |
|---|---|---|
| `civic_spaces.slice_members` | deleted its memberships | 5 |
| `civic_spaces.connected_profiles` | deleted its directory row | 1 |

`trg_decrement_slice_count` fired as designed. Your slice counts moved by exactly one each, which
is correct — the member left:

| Slice | Before | After |
|---|---|---|
| federal `US` | 6 | 5 |
| unified `UNIFIED` | 7 | 6 |
| state `18` | 4 | 3 |
| county `18105` | 3 | 2 |
| city `1805860` | 2 | 1 |

Your directory went from 7 rows to 6. The account had **0 posts, 0 replies and 0 friendships**, so
nothing was orphaned.

A second test account, `InventiveDewPanther`, was never in your directory and needed no change.

Both accounts are now `suspended` in `connect.connected_profiles`. We wrote that standing **by
hand**, deliberately skipping `connect.sanction_invitee`, because this was housekeeping and not a
conduct matter — see §3.

---

## 2. 🔴 The finding: your member search and directory do not filter suspended accounts

Reply 4 (2026-12-10) established that `is_suspended` is a security control, and CC_0613 put the
enforcement underneath it. That settled **posting**. It did not settle **visibility**, and we think
visibility was never examined.

These two hooks build the list of people a member can see and add:

```
src/hooks/useMemberSearch.ts      .from('connected_profiles')
                                  .select('user_id, display_name, avatar_url, tier')
                                  .ilike('display_name', `%${term}%`)
                                  .limit(50)

src/hooks/useMemberDirectory.ts   same table, filtered by slice_id only
```

**The only filters are the typed name and the slice.** Neither reads `is_suspended`, and neither
reads `account_standing`. We checked for `.eq`, `.neq` and `.not` on both files; the only one
present is `.eq('slice_id', …)`.

**So a suspended account stays addable as a friend and stays listed in the directory.** Suspension
stops them writing. It does not take them off the list.

This is not hypothetical for us any more. We nearly used your suspension flag as the mechanism for
hiding a test account, on the assumption that suspending would remove it from the friends list. It
would not have. We removed the directory row instead, which is why §1 exists.

**Our read on severity.** Nobody is suspended in your directory today, so nothing is exposed right
now. It becomes real the first time a member is suspended for conduct and the people who reported
them can still find them in the add-a-friend search. That is a bad moment for a product whose
promise is that the community is vouched for.

**What we would suggest, and it is your call:** filter on `is_suspended` in both hooks. Better, if
it is cheap on your side, do it where the data is read rather than in the client — Reply 4's own
argument applies here, that a client-side filter is a display choice and not a control. We are not
asking for a schema change; the column already exists and is already written correctly by our
mirror.

---

## 3. A gap on our side that this exposed, which you may care about

Our only admin suspend path (`POST /api/admin/accounts/:userId/suspend`) always calls
`connect.sanction_invitee`, which docks **the inviter** 0.25 tolerance, locks their invite slot for
60 days, and suspends the inviter outright if their tolerance reaches zero.

That is correct for "this member behaved badly." It is wrong for "this is a developer's test
account," which charges a teammate for tidying up after themselves. We are adding a non-punitive
admin suspend, and a proper test-account flag so this stops being a judgement call.

Mentioned here only because it explains why §1's standing write bypassed our own API.

---

## 4. What we are not asking for

Nothing in §1 needs a reply. It is recorded so that a count you measured yesterday and remeasure
tomorrow has an explanation attached.

§2 is the one we would like an answer on, even if the answer is "we disagree" or "later."

— Accounts team, 2026-12-14
