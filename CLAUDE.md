# Civic Spaces — working notes

Load the ev-primer skill before writing code; use ev-designer for any UI work.

Conventions that are not obvious from the code and that are expensive to get wrong. Keep this
short; if something needs a page, put it in `.planning/` and link it here.

Civic Spaces is the **Connect** pillar's forum: a member is placed into civic "slices"
(City, County, State, Federal, Unified) based on where they live, and each
slice has its own feed, posts and replies. Identity, location and representatives all come from
**ev-accounts** — this repo owns none of that, it reads it.

Since Phase 20 a member can also belong to **communities** — private, invite-only spaces that
borrow the same slice machinery but are joined by invitation rather than by address. EV
Volunteer Team and Braver Angels are the first two. A community is a row in
`civic_spaces.communities` pointing at a `slices` row, so posts, replies, notifications, flags,
the moderation queue and the suspension gate carry it with no second copy of any of them. See
the Landmines section and `.planning/phases/20-communities/20-DESIGN.md`.

## Getting it running

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # tsc -b && vite build — the frontend's only real check
```

🔴 **Stop the dev server you started, and never step around one that is already
running.** This checkout accumulated **twelve live dev servers over about two days** in
November 2026 — one session alone left 5181 through 5187 — and they were found only
because an unrelated session in another repo went looking. The shape was always the same:
the session found 5173 busy, Vite **silently** moved to the next port, the guards ran, and
the session ended without stopping anything. A background process outlives the session
that started it, so nothing ever cleaned up and the next attempt stepped around the pile
rather than clearing it.

Two things close that, and both matter:

- **`server.strictPort` is now set in `vite.config.ts`.** A second `npm run dev` fails with
  `Port 5173 is already in use` instead of quietly taking 5174. That error is not an
  obstacle to route around — it is the signal that a server is already up, so reuse it.
- **`scripts/with-dev-server.mjs` owns the lifecycle.** It reuses a server that is already
  running, starts one only when there is none, and stops what it started in a `finally`,
  including on Ctrl-C or a failed command. It will **not** run against a server that is not
  this checkout — ev-landing's Vite also wants 5173, and so does a second **worktree of this
  repo**, which is the sharper case because the only reason to have one is to hold a
  different branch. It probes `/@fs/<ABSOLUTE ROOT>/src/lib/writeAccess.ts` and requires
  `text/javascript`. The absolute path is the point: a bare path proves only that the server
  is *this app*, while Vite serves `/@fs/` solely inside its own workspace root, so a server
  rooted elsewhere 403s or falls through to the SPA fallback. A guard pointed at the wrong
  server reports nonsense that reads exactly like a real failure.

```bash
npm run guards:browser   # the 4 browser guards, ONE server, torn down after
npm run dev:status       # what is listening on 5173-5199, and whose it is
npm run dev:stop         # stop this checkout's strays — leaves other projects AND other
                         # worktrees of this repo alone; non-zero if one survives
npm run with-dev -- "npm run shoot:welcome -- --port {port}"   # anything else
```

`guards:browser` runs **all four even after one goes red** and exits non-zero if any did —
`&&` once let a known-red `check:place-entry` silently skip the other two. Per-guard
runtimes are in `.planning/phases/17-the-signed-out-arrival/17-VALIDATION.md`; budget
several minutes.

🔴 **No browser guard's colour depends on `.env.local` any more, and it must stay that way.**
**Four of them have**, one at a time, and each red was real every time and meant nothing every
time — which is how reading them became a ritual, and a ritual is how the first honest red
gets waved through. `check:place-entry` 3 was fixed by ef19569 (2026-11-18); `check:explore-gate`
`member-own-place` 7 and `check:auth-session` 11 were fixed on 2026-12-13, the same way —
and they landed in **PR #219 on 2026-12-16**, three days later. `check:place-entry` **run G**
was the fourth, fixed by `a5a7b69` (PR #258, merged 2026-12-30).

🔴 **The fourth one did not go red. It CRASHED, and took the five runs after it with it.**
Run G follows a shared link to `/post/mock-post-titled`, a **fixture** id: with
`VITE_SUPABASE_URL` set, the RPC goes to production, no post has that id, `locatePost` answers
`unavailable`, the welcome screen renders, and the 25s wait for the nav rail throws an
uncaught `TimeoutError`. The suite then prints the single word `FAIL` for a file that was
going to make twenty more assertions. **A guard that dies mid-file silently drops its own
coverage** — the same shape as the `&&` that once let a known-red check skip the two after
it, one level down, and the same shape `shoot:mod` was carrying in the same week. A bare
`page.waitForSelector` in a guard is that bug waiting; make the timeout a FAIL that carries
the page's own state and let the later runs execute.

⚠ **And it is the SECOND instance in `check:place-entry`.** Assertion 3 was fixed by ef19569
on 2026-11-18; run G arrived a month later in abfd532 (2026-12-16) and brought the class
straight back, in the same file, past the comment explaining it. **"This file was fixed once"
is not evidence about the file** — only running both arms is.

⚠ Keep the gap, not the
status: this paragraph was first written on 2026-12-13 as though the fix were already in
`main`, and for three days it described a repo that did not exist, while `guards:browser`
was genuinely red twice in the `.env.local` arm — `explore-gate` 7 on `hasPosts: false`
and `auth-session` 11 on `signedIn: 0`, both green in the fresh-clone arm the whole time.
Write down what has **merged**, never what is about to. The cause is
always the same: `import.meta.env.VITE_SUPABASE_URL` is unset on a fresh clone and in CI, so
the hooks answer from their own fixtures, and set here, so the real thing runs against
**production**. Route-stub the call, or drive the other arm of the branch — and where the stub
answers with a fixture, **mirror `devMockData.ts` and assert the mirror**, so the two arms
render the same words instead of merely both passing. 🔴 **Prove it both
ways before you claim it**, by running one tree twice —
`VITE_SUPABASE_URL= VITE_SUPABASE_ANON_KEY= npm run with-dev -- …` is the fresh-clone arm,
and process env beats `.env.local` in Vite, so nothing needs editing (you cannot edit that
file anyway — see the `.env.example` note below).

`{port}` and `{origin}` are substituted into the command. Prefer these over a bare
`npm run dev` in a second terminal whenever you are running a check rather than looking at
the app yourself — and if you do start one by hand, `npm run dev:stop` before you finish.

**A fresh clone needs no `.env`.** With no `VITE_SUPABASE_URL`, `npm run dev` opens straight
into local dev mode: a reserved `dev-guest` id, forum content (slices, posts, replies, friends)
from the fixtures in `src/lib/devMockData.ts`, and **real public data** — officials, elections,
meetings, compass topics — from the live ev-accounts API through the `/api` proxy in
`vite.config.ts` (`src/lib/evApi.ts`). The dev id's "Representing this community" list is the
real officials for the mock city (Asheville, NC), from the public by-area lookup.
`VITE_API_PROXY_TARGET` points the proxy at a local ev-accounts.

Forum content is members-only to **write**, and a community — `volunteer` and `community`
alike — is members-only to read at all; the
five public slice types became readable by anyone on 2026-11-02, through four RPCs and nothing
else. It stays synthetic locally either way. Extend `devMockData.ts`; never hardcode posts in components, and
never copy real members' posts or profiles into fixtures.

**The public read path is APPLIED (2026-11-02).** `anon` holds schema `USAGE` on
`civic_spaces` plus `EXECUTE` on exactly four RPCs — `get_public_slice`, `get_public_feed`,
`get_public_post`, `get_public_replies` — and **no table, view, column or sequence grant
anywhere**. Verified live: `/rest/v1/posts` as `anon` returns `401 permission denied for table`.
Reading City / County / State / Federal / Unified is open to anyone; **Volunteer stays
members-only**, and so does every future private slice type, because the gate is an allowlist
(D-28, `PUBLIC_SLICE_TYPES` in `src/lib/writeAccess.ts` and a literal array in the SQL — the two
are pinned against each other by `check:write-access`). Writing did not open and must not: a
visitor gets the read-only notice and no composer.

🔴 **`npm run check:anon-read` is a live-exposure test now, not a rehearsal.** 72 PASS / 0 FAIL
against production on 2026-11-02, all four authenticated viewers included — the first time
section 4 had ever run. A failure there means something is readable that should not be. Run it
after any migration touching `civic_spaces`, and periodically regardless. The four viewer JWTs
are minted from `SUPABASE_JWT_SECRET`; the fixture is synthetic and torn down after. The fixture
is committed at `scripts/rehearsal/18-02-section4-seed.sql` (+ teardown) — section 4 cannot run
against production data because production holds **zero friendships**, and D-49 is a claim about
one.

🔴 **Sections 1–3c are content-BLIND, and that is not a gap in the implementation — it is the
shape of the question they ask.** They assert the projection is narrow and the door is one door,
and every one of them is satisfied by a feed of invented people. On 2026-11-04 the guard read
44 PASS / 0 FAIL on a `federal:US` feed where **9 of the 11 posts anon was served were demo
personas** keyed `fake-author-N`, one making a voting claim about a named living politician.
**3d is the half that looks at who is talking**: every author of anon-visible content must have a
UUID-shaped `user_id`, because every `civic_spaces` row is keyed on the internal UUID. It is an
allowlist on shape, deliberately not a denylist of known fake prefixes. A failure is either
seeded content a visitor can read, or a WorkOS id meaning identity resolution broke for a real
member — the two are repaired differently and the guard says which it saw.

🔴 **An id's SHAPE is not proof it resolves, and 3d only ever read the shape — that is what
3e is for (2026-12-14).** The guard was green on a live `federal:US` post whose UUID-shaped
author has **no `connected_profiles` row**: a seed from the same March batch as the
`fake-author-N` personas beside it, which simply used a UUID where the others used a readable
prefix. It was served to signed-out visitors as **"Deleted member"** — migration
`20261204000000`'s label for an author with no profile row — so the product affirmatively
described someone who was never there. ✅ **That row was deleted from production on
2026-12-14**, and the guard now reads **48 PASS / 0 FAIL with `ACKNOWLEDGED_ORPHAN_AUTHORS`
still EMPTY** — empty is the outcome to want here; an acknowledged seed id is not.
3e asserts every anon-visible author **resolves**.
🔴 **It cannot tell you WHY one does not, and that is not a gap to close.** A seeded id and a
member who deleted their account (ev-accounts CA_0464 erases the profile, keeps the content,
and the memberships go too) are the same row here; they are repaired in **opposite**
directions — remove the content, or leave it alone forever. So a FAIL is adjudicated once by
a human into `ACKNOWLEDGED_ORPHAN_AUTHORS`, an **allowlist of ids and never a rule**: a rule
("no memberships and old enough") readmits the next seed batch silently. Never put a seeded
id in that list — that records giving up with the content still public.

🔴 **Any SECURITY DEFINER function added to `civic_spaces` from now on is anon-callable the
moment it is created**, because Postgres grants EXECUTE to PUBLIC by default and `anon` now
resolves the schema. Revoke it beside its own `CREATE FUNCTION`, the way `20261030000100` does
for all six of its own. `check:anon-read` asserts the anon-executable DEFINER set is exactly
those four.

🔴 **A migration that adds a callable function adds its `treasury.anon_execute_baseline` row in
the same file.** A weekly sweep of the shared database (Mondays, 02:47 UTC) fails on any function
`anon` or `authenticated` can EXECUTE that is not on that list, DEFINER or not (trigger functions
are exempt). The 14 community functions shipped without rows and had to be accepted afterwards
(treasury-tracker #531, 2026-12-30); until they were, a real new exposure would have hidden behind
the same failure. Insert `signature`, a `reason` that says who may call it and what the body
checks, and `accepted_anon_exec` (`false` unless signed-out visitors are meant to call it).
⚠ `signature` is the sweep's own text, **argument names included**, so renaming or retyping an
argument, or dropping the function, needs its old row replaced or deleted too. Copy it from
`treasury.anon_executable_functions()`. End the migration with this, inside the transaction and
after the grants and the insert, so that a missing row rolls the whole file back:

```sql
DO $$
DECLARE v_missing text;
BEGIN
  SELECT string_agg(f.signature, ', ') INTO v_missing
    FROM treasury.anon_executable_functions() f
    LEFT JOIN treasury.anon_execute_baseline b USING (signature)
   WHERE f.signature LIKE 'civic\_spaces.%'
     AND (b.signature IS NULL OR (f.anon_exec AND NOT b.accepted_anon_exec));
  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'not accepted in treasury.anon_execute_baseline: %', v_missing;
  END IF;
END $$;
```

🔴 **A DEFINER inventory is not a DEFINER audit** (ev-accounts, reply 11 §5, 2026-12-13 —
their phrase and their example). Their `CA_0349` enumerated nine `SECURITY DEFINER` functions
and spared `civic_spaces.mod_action` on the correct answer to the question it asked: *does
anything call this?* — it is called from `useModQueue.ts` as `authenticated`. The question it
did not ask is *what does this bypass?* `mod_action` is owned by `postgres`, which holds
BYPASSRLS, so its body runs with **every policy in this schema skipped**; five weeks later that
is why the suspension gate needed a line inside the function and could not be a policy. The two
questions have different answers and the first is no evidence about the second. Generalise it:
any inventory that enumerates a surface by asking who **uses** it is silent about what it
**bypasses**.

🔴 **And a third question about the same function: *does what it writes mean anything?*** Its
`suspend` branch wrote only our `connected_profiles` mirror, which enforcement never reads, so it
suspended nobody. `20261229000000` makes it call `connect.suspend_member(uuid)` first. Our
`account_standing` is a display copy: writing it alone is never a suspension.

**`CREATE OR REPLACE` on an EXISTING function is the one case that is already safe** — it
preserves the ACL, so replacing a pre-Phase-18 trigger function does not re-open it. Write the
revoke anyway, as `20261102000300` does: it costs nothing, it is idempotent, and a reader
should not have to query the catalog to know the function is shut. Note that revoking from
`authenticated` does **not** break a trigger — Postgres checks EXECUTE on a trigger function at
`CREATE TRIGGER` time, not on each fire.

To work against the real backend instead, copy `.env.example` to `.env.local` and fill in
`VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`; then `?dev=1` still opts into the dev id.
`VITE_SLICE_ASSIGNMENT_URL` is optional; without it the fire-and-forget slice-assignment POST
fails silently and you see the "no jurisdiction" state. `VITE_PLACE_RESOLVE_URL` is optional
too and is **not the same switch** — it turns on the signed-out *address* path, and the
endpoint it needs does not exist yet. Leave it unset. See "Talking to the rest of the
platform" below. It is in `.env.example`, commented out.

⚠️ **An agent session cannot edit `.env.example`.** Chris's user settings deny
`Read(.env.*)`, which matches the committed template as well as a real `.env`, and the
rule blocks `git` on that path too — so a session can see *that* the file changed and
never what it says. The line above took two round-trips of pasting shell commands that
the terminal line-wrapped, once leaving an uncommented fragment in a config file. If you
need to change it, hand the exact text to Chris for his editor rather than a long
one-liner, or ask him to add `Read(.env.example)` to the `allow` list.

The `?dev=1` token is unsigned and local-only. It is behind `import.meta.env.DEV` and is checked
last, after the `#access_token=` hand-off and the cookie session check, so a real session always
wins. Like a real token it is held in memory only (see "The access token" below).

**`?signedout=1` is the mirror of it, and is checked *first*.** Dev-only and session-scoped
(`sessionStorage`, like `cs_dev_place` — a fresh tab is signed in again), it makes this window
a signed-out visitor: it ignores any session (hand-off or cookie) for the life of the window. The reversed ordering is the whole point and is safe for one
reason: `?dev=1` **grants** a session, so it must never outrank a real one, whereas this only
ever **removes** one — there is no privilege it can confer and nothing it can mask. It is how
`check:explore-gate` reaches the signed-out screen on a fresh clone, where dropping `?dev=1`
does not sign you out (with no `VITE_SUPABASE_URL`, `useAuth` enters dev-guest mode
unconditionally).

**Local sign-in works with no setup (since F6-04).** `npm run dev`, click Log in: in dev the link
opens `/dev-sign-in`, a local copy of the sign-in page (ev-ui `dev-sign-in`, mounted in
`src/main.tsx` behind `import.meta.env.DEV`, so a build never contains it). It signs in through
the `/api` proxy, whose ev-ui `liveApiProxy` stores the live session cookie for localhost. In a
build, Log in goes to the real accounts hub as before. Without `.env.local` the forum content of a
real member is still not reachable (no Supabase), so most UI work stays on dev-guest.

🔴 **The access token is kept in memory only (security audit F6-04).** `src/lib/auth.ts` holds
it (ev-ui `createAccessTokenHolder`) and is the single source of the signed-in state; `useAuth()`
only reads that shared store. On load it deletes any old `cs_token` from both storage areas,
takes a `#access_token=` hand-off, else asks `/api/auth/session` (the httpOnly cookie). A 401 from
an API call refreshes from the cookie and retries once (`refreshingFetch`, also supabase-js's
`global.fetch`); only a 401 from the session check signs anyone out, never a 5xx. **Never write
the token to localStorage or sessionStorage, and read it only through `getAccessToken()` /
`authFetch()`.** `npm run check:auth-session` (browser, in CI) guards all of this.

**Sign-out and other open tabs.** "Sign out" in the profile menu calls `signOut()` in
`src/lib/auth.ts`: `POST /auth/logout` with `credentials: 'include'` (so the reply clears the
httpOnly cookie), then asks the cookie once more and only shows the visitor signed out if the
session really ended. A tab that signs out, or loads signed in, posts `signed-in` / `signed-out`
on the `cs-auth` BroadcastChannel (or writes that word to `localStorage['cs_auth_signal']` where
there is no BroadcastChannel); every other open tab then asks `/api/auth/session` itself. **The
signal carries the word only — never a token** — and the cookie's answer decides, so a stray
signal cannot sign anyone in or out. `check:auth-session` sections 7 and 8 drive two tabs.

**Member-only APIs still 401 for the dev id** (your own representatives, your compass answers).
Those panels fall back to fixtures for the dev id only; that is expected, not a bug.

**The frontend has no test framework.** No test script, no test files. What it has instead is
twelve `check:*` guard scripts, and **nine of them now run in CI** —
`.github/workflows/guards.yml`: five pure Node checks that read the shipped modules,
and four that drive the real app through Playwright against a `npm run dev` server.
`check:banners` is the tenth and runs weekly on a schedule instead
(`.github/workflows/banner-drift.yml`), because drift there arrives with no commit to hang a
PR check off. `check:grants` and `check:anon-read` (eleventh, twelfth) run by hand only: each needs a privileged
`SUPABASE_DB_URL` plus `psql`, which CI does not have (`db-surface.yml` is the manual-dispatch job ready for when it does).

🔴 **Running in CI is not the same as being required.** "Required to merge" is a
branch-protection setting on `main`. Since 2026-11-25 it lists **`build`, `Guards (pure)`,
`Guards (browser)` and `Guards (welcome)`** — all four. Read it with
`gh api repos/EmpoweredVote/civic-spaces/branches/main/protection`. `enforce_admins` is `false`,
so an admin merges past all of it — which is how #139 landed, self-approval being impossible.

🔴 **None of it runs on a direct push to `main`.** Every workflow that gates a PR —
`guards.yml` and `build-check.yml` — triggers on `pull_request` only; neither has a `push`
or `workflow_dispatch` trigger. So a commit pushed straight to `main` skips review AND all
seven guards, and deploys to production ~3 minutes later. `enforce_admins: false` means the
push is accepted: the remote prints `- N of N required status checks are expected` (N is 4
since 2026-11-25) and takes it anyway, which is the only warning you get and reads like noise. This happened on
2026-11-05 — `gh pr merge --delete-branch` leaves you checked out on `main`, and the next
commit went there. Check `git branch --show-current` before `git commit`, not before the
push; by push time the commit exists and undoing it means force-pushing a shared branch.

🔴 **Retargeting a PR's base runs NOTHING, and the silence reads as green (2026-12-16).**
`pull_request` defaults to the activity types `opened`, `synchronize` and `reopened`; changing
a PR's base fires `edited`, which is in none of them. `guards.yml` and `build-check.yml`
declare no `types:` at all, and `docs-auto-approve.yml` lists four that do not include it — so
all three skip a retarget. This bites on a stacked PR: #230 was based on #229's branch, where
`branches: [main]` meant **zero** check runs rather than skipped ones (`total_count: 0`, while
`mergeStateStatus` still said `CLEAN`, because a feature branch carries no protection).
Pointing it at `main` afterwards started nothing; the six runs that appeared came from an
unrelated rebase — a `synchronize`. **Close and reopen the PR** to fire `reopened`, or push to
it; and read `total_count` on the head SHA rather than the colour of the checks area, because
no job at all and every job passing look identical there.

`Guards (browser)` was promoted from advisory on 2026-11-05, after #133. The case was that
#133 deleted the `<PlaceStrip>` mount with `tsc -b` and `build` both green, and nothing
required could see it; `check:place-entry` found it by hand days later. Measured before the
change, not guessed: the job runs **4–5 minutes** (not the ~10 it can appear to take while you
watch it — that includes queue time), ~1 PR/day reaches `main`, and 40 runs held 28 success,
0 failures, 5 cancelled-by-superseding-push. It runs in parallel with `build`, so what it costs
is the PR's critical path, ~30s → ~5min.

🔴 Promote or demote a check with the **contexts** endpoint, never a `PATCH` of the protection
object — a PATCH replaces the whole config and silently drops anything you did not re-send
(`require_last_push_approval`, `strict`, the review count):

```bash
gh api --method POST   .../branches/main/protection/required_status_checks/contexts -f 'contexts[]=Guards (browser)'
gh api --method DELETE .../branches/main/protection/required_status_checks/contexts -f 'contexts[]=Guards (browser)'
```

`Guards (welcome)` followed on 2026-11-25, and on a thinner case: **5 runs, 2026-11-22 to
2026-11-25, 5 success / 0 failures / 0 cancelled** — three days, not the week originally
planned. What carried it is that the cost is provably zero rather than small: it is a parallel
job in the same `guards.yml` run as `Guards (browser)` and finishes in **2m00s** against that
job's 4m49s, so it cannot extend a PR's critical path while browser stays required. The only
exposure it adds is flakiness, and the sample backing it is 5 runs, not 40.

If these ever turn flaky, a required flaky check is worse than an advisory solid one —
but the fix is to harden the guard, or to keep only `check:place-entry` required (it is the
mount-deletion guard and the fastest of the three browser guards), not to demote the lot.

🔴 **Still run them by hand before you claim anything works.** CI runs them on a pull request;
it does not run them while you are working, and `npm run build` on its own has never been
enough. It cannot see a deleted mount: PR #133 removed the `<PlaceStrip>` mount and left
`enterPlace` with one call site that renders only when signed out, silently removing "look at
another place" for every member while `tsc -b` stayed green. `check:place-entry` caught it,
by hand, days later. That is what the guards are for and why they are worth the minute.

🔴 **The type-check depends on `tsc -b`.** The root `tsconfig.json` is a solution file
(`"files": []` plus `references`): plain `tsc` on it compiles zero files, and Vite transpiles
with esbuild without type-checking. If you add a `tsconfig.*.json`, add it to `references` or
nothing will check it.

**Branch from `origin/main`, after a `git fetch`** — local `main` here is routinely tens of
commits behind. It does **not** diverge (no local-only commits), so a plain fast-forward is
all a stale `main` needs — nothing to salvage. If checking out `main` looks like it reverted
files, that is a behind-by-N branch, not lost work; check the counts
(`git rev-list --left-right --count origin/main...main`) before reacting.

**Merging: `main` needs a passing `build` and one approving review.** A PR whose files are
*all* `.planning/**` or `*.md` is approved automatically by
`.github/workflows/docs-auto-approve.yml`; one non-doc file and it is a normal review. The
allowlist is the security boundary, so `.github/**` is excluded — a PR touching CI never
auto-approves, including one that edits that workflow. `build` is required either way, and
since 2026-11-25 so are all three `Guards` jobs (see above) — so an auto-approved docs PR
still waits out `Guards (browser)`'s ~5 minutes.

🔴 **Slice assignment lives in the ev-accounts engine, not in this repo.** It was folded in
per ev-cto decision 0018 and is **canonical at `ev-accounts/backend/src/civic_spaces/`**,
endpoint `POST /api/civic-spaces/assign`. Any change to slice-assignment behaviour goes there.
The old standalone copy (`services/slice-assignment`) was deleted on 2026-10-26; it is in git
history if you need to read it. Its Render service, `civic-spaces-slice-assignment`, left the
Blueprint in ev-infra#4 (2026-11-09).

**The frontend half stays active.** `src/lib/sliceAssignment.ts` builds
`${VITE_SLICE_ASSIGNMENT_URL}/assign`; production points that env var at the engine base
`https://api.empowered.vote/api/civic-spaces`.

## Where things are on screen

`AppShell.tsx` is the frame and holds nearly all the state. Reading it first saves an hour.

| On screen | File |
|---|---|
| Top bar, tab bar, the whole grid | `components/AppShell.tsx` |
| Left nav rail (and its mobile drawer) | `components/NavSidebar.tsx` |
| Slice tabs (below `lg`, where the rail is a drawer) | `components/SliceTabBar.tsx` |
| Sibling-shard switcher | `components/SliceSelector.tsx` |
| No-jurisdiction empty state | `components/LocationPrompt.tsx` |
| One slice's feed (posts + composer) | `components/SliceFeedPanel.tsx` |
| A post / a reply / a thread | `components/PostCard.tsx`, `ReplyCard.tsx`, `ThreadView.tsx` |
| Banner above the feed | `components/HeroBanner.tsx` |
| Desktop right column | `components/Sidebar.tsx` |
| Mobile collapsible version of it | `components/SidebarMobile.tsx` |
| The sidebar widgets | `components/widgets/` |
| Profile page | `components/ProfilePage.tsx` + `Profile*.tsx` |

Layout is a nav rail plus a nested content grid: `lg:grid-cols-[240px_minmax(0,1fr)]` outside,
and `md:grid-cols-[minmax(0,1fr)_clamp(17rem,26%,20rem)]` inside for feed and sidebar, with the
hero banner spanning both on its own row. The sidebar track follows the space available rather
than the breakpoint — 272px on tablets and laptops, 320px only from ~1440px. Each is a rounded
card on a tinted page. The rail is pinned from `lg` up and becomes a slide-over drawer below
it, where `SliceTabBar` carries navigation instead. The right sidebar is hidden below `md`
(`SidebarMobile` takes over, above the feed) and hidden entirely on a community tab — where
the content grid also collapses to one column, or the sidebar track would survive as dead
space. Both side panels also collapse by choice, remembered in `localStorage` under
`cs_nav_collapsed` and `cs_sidebar_collapsed`: the rail to a 4rem icon-only track
(`lg:grid-cols-[4rem_minmax(0,1fr)]`, labels kept as `sr-only`), and the sidebar out of the
grid entirely from `md`, toggled from the end of the Explore / Conversations bar.

Routing is **wouter**, with two routes: `/profile/:userId` and `/post/:postId`. Everything else
is tab state inside `AppShell`, persisted to `localStorage` under `cs_active_tab`.

🔴 **A thread's URL is the only URL the feed has.** `/post/:postId` resolves through `locatePost`
in `useNotificationRouting`, which returns `own` / `sibling` / `unavailable` — one resolver behind
both notification clicks and shared links. `unavailable` is deliberately one outcome for
not-found, deleted and not-yours alike: splitting it would reveal whether a post the member
cannot read exists. A signed-out visitor's link is stashed at `localStorage['cs_pending_post']`
and replayed after login, because the accounts hub is sent a fixed redirect with no path.

## Landmines

🔴 **A COMMUNITY IS NOT IN THE `slices` RECORD, and putting it there loses communities
silently (Phase 20).** `useAllSlices` returns `Partial<Record<SliceType, SliceInfo>>` — keyed
by slice **type** — and every community shares the type `community`, so two of them collapse
into one slot and the second disappears with no error, no empty state and nothing in the
console. They are an **array**, from `useCommunities`, hoisted to `AppShell`; a community's
own slice is reached by id through `slicesById`. The mapping lives in `src/lib/sliceRecord.ts`
so `check:write-access` can load it (93 pins exactly this, mutation-tested).

🔴 That exclusion is also what keeps a community-only member from being **stranded**.
`hasJurisdiction` decides whether `/assign` is ever called (`useEnsureSlices` takes
`hasGeoSlices`), and `showFeedForMember` wants `hasJurisdiction || slices['unified']`. A
community counting as a slice means someone whose first membership is a community reads as
already placed, never gets a federal or unified row, and sits on `<LocationPrompt />` with
their community behind it.

🔴 **EV Volunteers' slice is still `slice_type = 'volunteer'` in the database, and must stay
that way until ev-accounts stops calling `assignVolunteerIfEligible`.** They resolve it with
`findActiveSliceForGeoid('volunteer', 'VOLUNTEER')` on every `/assign`; flip the type first
and the engine finds no row, **creates a second volunteer slice**, and starts adding members
to the wrong space, silently. On screen it is a community like any other — the UI reads the
`communities` row, never the type. The order is in `.planning/phases/20-communities/20-DESIGN.md` §7.2.

🔴 **`slices_select_authenticated` is NOT `USING (true)` any more, and restoring it republishes
every private space (2026-12-28).** It was the blanket until `20261228000000`, which was
harmless while every slice was a place — geographic slices are public anyway, served to `anon`
through the four RPCs. Seeding a `community` slice put a row **naming a third-party
organisation** behind it, and a signed-in account with no memberships at all read
`{"slice_type":"community","geoid":"BRAVER_ANGELS","current_member_count":1}`. Everything else
was already withheld; the leak was the `slices` row alone. The policy now reads *a place is
readable by any member, a private space only by someone in it*, with **`volunteer` in the list
so it survives A1** — flip that type without it and the leak returns silently.

🔑 Two things make that narrowing safe, and both are worth knowing before you touch it. **RLS
on `slices` constrains exactly one role**: the policy is `TO authenticated`, the ev-accounts
engine connects as `civic_spaces_app` which holds **BYPASSRLS**, and `anon` holds no grant at
all. And **`posts_select_sibling_slice` / `replies_select_sibling_slice` each join `slices`
twice** — a policy subquery runs under the caller's own row security — but they cannot reach a
community, because that needs membership in a slice sharing `(slice_type, geoid)` and a
community has exactly one. ⚠ **That last part is load-bearing: give a community a second shard
and the sibling arm opens it across shards.** `useSiblingSlices` is the only read in `src/`
with no membership filter, which is why geographic types stay unrestricted. The full table of
readers, and the 3 viewers × 8 metrics measured either side, are in
`.planning/phases/20-communities/20-VERIFICATION.md`.

🔴 **A community's name, tagline and mark are ROW VALUES.** "Volunteer team" → "EV Volunteer
Team" was one `UPDATE`-shaped seed, not six string edits, and `check:write-access` **92** goes
red if a community display name appears as a literal in `src/` — comments stripped first, both
controls carried, and **`devMockData.ts` deliberately exempt**, because `MOCK_COMMUNITIES` is
the dev copy of the row and has to carry a name to render at all. ⚠ So the name *does* reach
`dist`: one occurrence, from that fixture, confirmed in the live bundle 2026-12-28. "Nowhere in
`src/`" is the wrong summary of this rule, and the exemption is the whole reason the guard can
be as strict as it is everywhere else. `icon_url` is **NULL** for a community with no licensed
mark — the common case, not an error state: the row renders its name and a generic glyph, and
never a placeholder or another group's logo.

🔴 **92 COVERS THE NAMES THIS REPO SEEDS, AND SINCE 20-02 THAT IS NO LONGER ALL OF THEM.** A
super-admin creates a community from a form now, so the set of real names is **unbounded and
lives only in the database**, while the guard runs in CI with no database. It cannot assert "no
string in `src/` equals a `communities.name`"; it asserts "no string in `src/` equals a name this
repo's migrations seed", and the list is **derived from those migrations** rather than written
out — 3 names as of 2026-12-30, with a third control that fails if the derivation stops finding
the known ones, because an empty alternation would otherwise pass forever.
⚠ **Until 2026-12-30 it was two hand-written spellings of ONE community** while calling itself
"no community display name is hardcoded in src" — a planted `'Braver Angels'` literal passed it,
measured. Same shape as guard 99's two-filename allowlist and the 43 banners nobody noticed.
⛔ **Do not try to close the remaining gap with a cleverer pattern.** A regex that tried to tell a
community name from any other capitalised string would fail on correct code and pass on the real
thing. For a community created through the form, the protection is a **habit — read the name from
the row** — not a check, and that is worth knowing before you trust a green run.

🔴 **Every feed panel is mounted at once — a hook inside one fires 6×.** `AppShell` renders all
five `FEED_TABS` simultaneously and hides the inactive ones with CSS `hidden`.
That is deliberate: it preserves scroll position and the React Query cache across tab switches.
The consequence is that any hook you add inside `SliceFeedPanel` runs six times on load.
⚠ **Communities deliberately do NOT follow that pattern** — only the active community's panel
is mounted, because the design is for thousands of them. The price is scroll position across
community switches, and it was paid knowingly (design §7.6).

**So sidebar and shell data hooks are hoisted to `AppShell` and passed down as props.**
`useRepresentatives` and `useCompassData` are each called once there, and `Sidebar` /
`SidebarMobile` / Explore receive the results. `useToolCoverage` is **defined and still has no
caller** — the rule is right, that hook simply has no consumer yet, so hoist it when you give it
one rather than calling it from a panel. (`useCompassData` was in the same state until Phase
16-07 made Explore its first consumer.) Follow that pattern; do not call a shared hook
inside a panel. Where a hook genuinely needs per-slice data, render its component only for the
active tab (`SliceSelector` does this) or wrap it so the hook still runs unconditionally
(`ActiveHeroBanner`, `SliceNewsWidget`).

🔴 **A `42501` from a write is not just an error to display — it closes the door.**
`profile.is_suspended` is read from our `civic_spaces.connected_profiles` mirror (through the
`my_profile_standing` RPC since 2026-12-16 — see "Five columns" below), which
is **not** the suspension: `connect.connected_profiles.account_standing` is, and ours is
written after it inside a `try/catch` that logs and never rethrows (ev-accounts reply 12
§1, measured). So a suspended member can hold a page whose every control says they may
write and whose every write RLS refuses. `src/lib/writeRefusal.ts` latches that refusal
page-wide; `writeGate()` in `writeAccess.ts` folds it into `whyNoWrite`'s answer at
AppShell's three gates, and the surface renders `ReplyClosedNotice`'s **null-reason**
branch — no control, and a sentence naming nothing.

🔴 **`writeGate` takes THREE inputs, and `is_suspended` is the third (2026-12-13).** It used
to be read at three call sites that each did something different with it: a toast in
`handleCompose` saying *"Your account is suspended"*, a `disabled` FAB beside it, and a
`ThreadView` that dropped "Write a reply" with no notice at all. So one member met a
**distinct suspended state** when the mirror had landed and the **generic** notice when it had
not — the inconsistency the 2026-12-13 decision settles. It is now one `useProfile` read
hoisted to AppShell and passed to all three gates, Volunteer included (whose bare
`isViewOnly={writeRefused}` was the drift waiting to happen — a hand-written `||` there would
have left it the one surface a suspended member could still write in). **Do not restore a
check at a call site**; `is_suspended` reaches a surface as `isViewOnly` and nothing else.
The two inputs are complementary, not alternatives: the mirror is **sound when true**
(`connect` is written first, measured — ev-accounts reply 12 §1) and unreliable when false,
and false-when-suspended is exactly what the `42501` latch catches. Unlike the latch, this
term is a live read and reopens if the mirror clears.

🔴 **Suspension is also a VISIBILITY question, and the answer is a SPLIT — never a filter
(2026-12-14).** Until accounts note 13 §2 found it, suspension stopped a member writing and
left them in the add-a-friend search, so the people who reported someone could still find and
add them. The client reads `connected_profiles` **nine times across eight hooks**, for two
different purposes, and they want opposite answers:

| purpose | hooks | a suspended member |
|---|---|---|
| **discovery** — "can I add them" | `useMemberSearch` (×2), `useMemberDirectory` | **hidden** |
| **attribution** — "whose post is this" | `useFeed`, `useBoostedFeed`, `useThread` (×2) | **shown** |

⛔ **Do not "finish the job" by copying the filter onto the feeds, and do not push it down into
a view or an RLS policy.** Suspension is not deletion: the posts stay in the feed, so a
row-level hide takes a suspended member's **name** off their own past posts and leaves the
words there — in public, to readers with no account. A row-level gate cannot tell the two
purposes apart, which is the whole reason this lives in the client. `useFriends` and
`useProfileById` are **undecided** product calls and are asserted in neither direction;
`useProfile` is the viewer reading themselves (`writeGate`'s third input, above).

The filter is `is_suspended IS NOT TRUE`, matching every public RPC, and the form that fails
**open**. Hiding an active member cannot happen: `connect` is written before our mirror in a
`try/catch` that never rethrows, so `true` implies genuinely suspended. Since 2026-12-16 it runs
**on the server**, inside the `discoverable_members` RPC (ev-accounts `CA_0749`), not as a
client `.not(…)` — see "Five columns" below for why the client cannot apply it any more.
🔴 **`check:write-access` 82–88 pins all of it, and 82 is the one that matters**: it
**enumerates** the readers from `src/hooks` and fails on any file it has not been told about —
our own note 14 first counted this surface by hand, said seven, and missed `useThread`'s two.
83 fails if a discovery read stops going through the RPC, 84 if an attribution read gains a
filter or the RPC, and
🔴 **85 guards the pagination the filter would otherwise break silently**: `useMemberDirectory`
pages on `slice_members` and filters profiles **afterwards**, so "a short page is the last
page" would stop the directory at the first suspended member in `user_id` order and hide
everyone after them. Page on what the paged query **read** (`lastPage.fetched`), never on what
survived the filter.

🔴 **Five columns: a signed-in member reads only `user_id`, `display_name`, `avatar_url`, `tier`
and `created_at` of `connected_profiles` (audit D4-06, ev-accounts `CA_0749` + `CA_0750`,
2026-12-16).** `account_standing`, `is_suspended`, `updated_at` and `ui_theme` are refused to
`authenticated` for **every** row, the member's own included — a column grant cannot say "your
own row only". Two consequences, both easy to reintroduce:
- **Selecting OR filtering a refused column is a `42501` for the whole request.** Postgres needs
  read permission on a column to use it in a `WHERE`, not only to return it, which is why the
  discovery filter had to move into `discoverable_members`. `select('*')` fails too.
- **The viewer's own standing comes from `my_profile_standing()`** (no argument; it reads the
  caller's row by the JWT). `useProfile` merges it into the profile; `writeGate` is unchanged.
  `check:write-access` **87** scans every direct read in `src` for a refused column (with a
  planted control that must fail first) and **88** pins `useProfile`'s RPC.
- The `public.connected_profiles` view is `security_invoker` and names the refused columns, so it
  is now **wholly** unreadable to `authenticated`, granted columns included — Postgres checks every
  column a view names. Nothing reads it as a member; read the `civic_spaces` table.
Both RPCs are `SECURITY DEFINER`, revoked from `PUBLIC` and `anon`, granted to `authenticated`
only, so `check:anon-read` 3a's four-RPC set is unchanged.

🔴 **The null-reason sentence is SURFACE-AWARE**: `replyClosedFallbackSentence()` in
`writeAccess.ts` — "Posting is not available here." on the feed, "Replying is not available
here." in a thread. It was `'Replying…'` on both, inlined in `ReplyClosedNotice`'s JSX, so
the feed told a member replying was unavailable at the moment they tried to **post**; being
inline is why no check could see it.

🔴 **`replyClosedCopy` takes the surface too, since 2026-12-14** — `replyClosedCopy(reason,
surface)`, a **required** second argument, so a missed call site fails `tsc -b` rather than
silently taking the thread copy. The three reasons that **name an action** have two halves
(`signed-out`, `other-place`, `sibling-shard`); `no-slice` names none and is **identical on
both surfaces on purpose**, held there by assertion **49d** so that a later pass "finishing
the job" goes red instead of quietly doubling a string. The seam is one helper, `perSurface`,
in that module — never a conditional per call site. **Both halves of every pair are written
out**, never derived by substitution: a `.replace(/[Rr]eplying/)` over Chris's words is the
same move `check:place-resolve` 46/47 exist to catch on the county join.

🔴 **D-36's pin is `check:write-access` 49, and this file said 51 until 2026-12-14.** 51 is
**D-04** (an Inform account and a Connected non-member get identical copy). The wrong number
was also in `writeAccess.ts` and in #220's body — one slip, copied three times, which is what
a pointer does. D-36 is now pinned twice, **49a** (thread, Chris's 2026-11 wording verbatim)
and **49b** (feed), because one pin on one surface is how the other drifts unseen.

🔴 **The action label is split too**, one pass later the same day — "Connect an account to
post" on the feed, "Connect an account to reply" in a thread, pinned per surface by **50**.
It was held back from that pass on the argument that it names the *account* the viewer
connects rather than the keystroke they meant to make; that is true of "Connect an account"
and not of the three words after it, and on the feed it left a button offering to reply beneath
a sentence about posting. 50's real subject — that neither half says "sign in" — is
surface-invariant and is still checked on both. It is the **only** label here that names an
action: "How civic spaces work" and "Check the address on your account" name none and stay
single, held by **50b**, which fails both ways (a label left behind, or one split for
symmetry). **50c** is the leak check, the label's half of 49e: no feed label may name
replying, no thread label may name posting.

- **Add a write path, call `noteWriteError(error)` beside its `throw`.** Four hooks do
  (`useCreatePost`, `useCreateReply`, `useEditPost`, `useDeletePost`). A fifth that does
  not is a surface that goes on offering a composer the database can only refuse.
- 🔴 **The notice must never name suspension**, and the latch must never learn to guess.
  A suspended account and a membership that moved under an open page produce the
  identical `42501`; `mod_action` already raises one `'forbidden'` for both the roster
  check and the standing check rather than disclosing which failed. Chris took this
  decision on 2026-12-13: the generic notice, not a distinct suspended state.
- **A 401 is excluded on purpose.** "We do not know who you are" has a different remedy
  — `refreshingFetch` already retries — and latching over an expired token would strand
  a member who only had to sign in.
- **Nothing clears the latch but a reload.** Above all not a later `is_suspended: false`:
  the mirror's unreliability is the whole reason it exists.
- 🔴 **`?refusewrites=1` (dev-only, session-scoped) forces the 42501** so the path can be
  driven on a fresh clone. It drives the **error path**. `is_suspended` is false for every
  row in production and the gate's input is another team's table, so **nothing in this
  repo is evidence that an end-to-end suspension renders correctly** — do not let a green
  run be written down as one. `check:write-access` 64–81, 77a–77g and 82–88 cover the pure half
  (the gate's arithmetic and the two fallback sentences), and `check:write-refusal`
  **section 4** covers the wire: it route-intercepts our own `connected_profiles` request and
  the `my_profile_standing` RPC (which carries the standing since 2026-12-16),
  hands the shell a true `is_suspended`, and reads the feed and the thread, with an
  active-arm control first. 🔴 That is evidence the INPUT PATH renders right, and still not
  evidence of an end-to-end suspension — the rest of that chain is ev-accounts'.
  🔴 It has to intercept, because **`MOCK_PROFILE` in `devMockData.ts` has no consumer** —
  a dead export, so dev-guest's profile is simply null and flipping that constant changes
  nothing on screen.

🔴 **A member can READ other shards of their own jurisdiction, and must not be offered a write.**
Two permissive SELECT policies grant read access to posts and replies in any slice sharing
`(slice_type, geoid)` with one they belong to — see
`supabase/migrations/20260917000000_sibling_slice_read_access.sql`. Nothing crosses a
jurisdiction, because the join requires geoid equality, and every write path stays closed
(`slice_members` has no INSERT/UPDATE/DELETE policy at all).

The trap is the UI half. RLS rejects those inserts, so any control that offers one can only
produce an error — and gating it in the feed is not enough. **Gate the feed AND the thread.**
`isViewOnly` has to reach `SliceFeedPanel` (hides the FAB and composer) and `ThreadView`
(hides the reply composer, and passes `canWrite={canWrite && !isViewOnly}` plus no `onReply`
to `ReplyCard`). Shipping only the first half is exactly what happened once already.

🔴 **A member's id is NOT the token's `sub`.** The accounts platform accepts tokens from
two issuers since the WorkOS AuthKit cutover (2026-08-28, ev-accounts decision 0002).
Supabase `sub` is the internal UUID; **WorkOS `sub` is a WorkOS id (`user_01…`)** and the
internal UUID travels in the **`external_id`** claim. Every civic_spaces row is keyed on
the UUID.

Three places resolve identity and **all three must agree**, or a request authenticates as
one person and reads rows as another — which surfaces as missing data, not as an auth
error:

| layer | file |
|---|---|
| frontend | `decodeUserId` in `src/lib/auth.ts` |
| service | `resolveInternalUserId` in **`ev-accounts`** `backend/src/lib/tokenIdentity.ts` |
| database | `civic_spaces.current_user_id()` — 21 RLS policies across 9 tables call it |

The frontend and the database are `external_id` first, then `sub`. Change them together.
An unlinked WorkOS account (no `external_id`) resolves to its own WorkOS sub, matches
nothing, and sees nothing — fail-closed by design.

🔴 **The service layer moved, and it does not use that rule.** Slice assignment is now the
ev-accounts engine (`POST /api/civic-spaces/assign`), whose `requireAuth` resolves through
`resolveInternalUserId` — which is **issuer-aware, not first-one-wins**: a Supabase token
takes `sub`, a WorkOS token takes `external_id` *and returns null if it is absent*. So an
unlinked WorkOS account is **rejected outright** there, rather than authenticating as its
WorkOS sub and reading nothing. Both fail closed; they fail closed differently, and only
one of them looks like an auth error.

The old standalone service's `verifyToken.ts` (deleted, in git history) was **deliberately
not carried into the engine** — it 401'd every WorkOS member after the cutover. Do not use
it as the reference implementation.

The symptom of a mismatch: the member queries `user_id=eq.<WorkOS sub>`, matches zero rows,
and sits on "Setting up your civic spaces…" forever, because an empty membership list is
indistinguishable from a new account and `useEnsureSlices` keeps retrying.

**Supabase Third-Party Auth must trust the WorkOS issuer**, or every `/rest/v1/*` call
401s. That is project config, not SQL, and not in this repo. (The engine carries its own
issuer config.)

🔴 **Neither `cs_token` (this app's old key) nor `ev_token` (Compass's) exists any more** — both
apps hold the token in memory (F6-04). A snippet that reads either from localStorage finds
nothing; use `getAccessToken()` from `src/lib/auth.ts`.

🔴 **Realtime does not follow the `accessToken` callback by itself (2026-12-21).** supabase-js
calls it once at module load and hands Realtime the answer as a fixed token it never refreshes —
the anon key whenever the session arrived later — so the bell joined as `anon` and Postgres
logged `invalid column for filter recipient_id`. Open every Realtime subscription through
`useMemberChannel` (`src/lib/realtimeAuth.ts`): it calls `realtime.setAuth()` with no argument
and subscribes only on a member's token. `npm run check:realtime-auth` (pure, in CI) pins it.

**Scroll positions are restored manually** in `AppShell` via `scrollRefs` / `scrollPositions`.
If you restructure the feed column, that restoration is the thing most likely to break, and it
breaks quietly.

🔴 **A hero banner can change photographer with no diff on our side.** State, federal and
geoid-keyed county banners come from Essentials' shared bucket (`src/lib/banners.ts`), and
Essentials replaces one by swapping the bytes behind a stable URL. No path changes, so
`tsc -b`, the Vite build and every 404 check stay green while the credit we render beside
it becomes the wrong person's name — and attribution on a CC BY / CC BY-SA image is a
licence condition. Treasury Tracker published a wrong photographer for three weeks this
way. Run `npm run check:banners` (network, not in `npm run build`) when you touch banner
code and periodically regardless; it diffs the live bytes of all 376 assets against
`src/lib/banners.manifest.json` (`--rebuild` re-derives that from source).

🔴 **The other half of that guard is the CATALOG, and it is the half that was missing
until 2026-11-17.** The byte check only ever looks at assets we already recorded, so a
banner Essentials *adds* is invisible to it **by construction** — a green run proves
nothing about coverage. This repo sat **43 places behind for two months** that way: a
member visiting Reno got the generic Wikipedia fallback while a credited Reno banner was
published and unused. `check:banners` now also compares Essentials' published asset paths
against the paths `banners.generated.ts` actually references, reporting `RETIRED` (we
point at a path Essentials dropped — a state republished at `-vN` looks exactly like
this), `UNCREDITED` (we point at an asset with no author) and `UNUSED` (a credited banner
we reference nowhere). Both directions join on **bucket path**, never a place name, for
the same Portland ME/OR reason the generator does.

🔴 **The two halves have different fixes, and `--write` is only ever the byte one.** Byte
drift means verify the author on Commons, then `--write`. Catalog drift means the table
has fallen behind: pull essentials, `npm run gen:banners`, then `--rebuild`. Using
`--write` on a catalog finding just records that we have given up on an asset. The
manifest's `unusedAssets.paths` is an acknowledged baseline of **3** credited banners, and
they are **two different things**. The guard used to call all of them "blocked upstream",
which was true of only two; since 2026-12-09 the settled ones are listed in
`SETTLED_UNUSED` in `check-banner-drift.mjs`, the green summary splits the count (2 blocked
upstream, 1 settled), and a settled path coming *into* use **fails the run** as `REGRESSED`
rather than congratulating you. 🔴 It is the one catalog finding where `gen:banners`,
`--rebuild` and `--write` are all wrong: each records the regression as the new normal, and
`--rebuild` drops the path from the baseline so every later run is green with the displaced
banner still gone:

- `cities/riverside.jpg` and `cities/temecula.jpg` are the upstream ask. `coverage.json`
  publishes **no geoid** for them, a geoid is the only key we are allowed to use, and a
  member in those places is seeing the generic fallback right now. Shrink this; never grow
  it to make the check pass. (It was 6 — Atlanta, Boise, Jackson and El Paso County CO have
  since been published and are in use.)
- 🔴 `counties/marion-county-in.jpg` is **settled, and will never leave the list.**
  Indianapolis and Marion County are one consolidated government on one geoid, `18097`, and
  that geoid is Indianapolis's skyline (`cities/indianapolis.jpg`). The generator's cities
  loop claims it first and the registry-only fallback is guarded by `!places.has(geoid)` —
  but **the counties loop in between has no such guard**, so a Marion row in `coverage.json`
  would silently move `18097` to the courthouse. ev-accounts measured exactly that on
  2026-12-02 with such a row briefly in place, which is why Essentials deliberately ships no
  Marion coverage row. Do not report this one upstream and do not "fix" it: the fix takes
  Indianapolis's banner away. Any future consolidated city-county keyed on its county geoid
  lands here too.

All credits and paths live in `src/lib/banners.generated.ts` — **generated**, via
`npm run gen:banners`. It reads Essentials' `/banners.json` (credits, joined on bucket
**path**, never on a place name — Portland OR and Portland ME share a key and differ only
by filename) and `/coverage.json` (geoids). ⚠️ The place→path half comes from a **local
essentials checkout on disk** (`--registry`, default
`C:/Transparent Motivations/essentials/src/lib/buildingImages.js`), not from the network
like the other two — so `git pull` it first or you generate against a stale registry while
the live catalogs are current.

🔴 **`git pull` is not the whole check: a registry can be CURRENT and still dirty.** On
2026-12-09 that checkout was `0/0` against `origin/main` and *also* carried two uncommitted
files, one of them `buildingImages.js` itself — another session was mid-task resolving the
two counties essentials#304 held back (`06031` Kings, `06071` San Bernardino). The generator
read the modified file. Nothing wrong reached `banners.generated.ts`, and the reason is worth
knowing because it is **not** the procedure: the generator joins the registry against the
**live published** `/banners.json`, and those two assets were not published yet, so the join
dropped them. Had the uploads landed while the registry commit was still local, both would
have shipped here from work that does not exist upstream. So run **`git status` in the
registry checkout, not just `git rev-list` against `origin/main`** — and if it is dirty, it
is someone else's work in progress: do not stash it, do not check it out, ask. Then prove the
output by name (`06031` absent, not "+55 looks right"): a count that matches is not evidence
about *which* entries you got.

Never hand-edit it, never transcribe credits
from Essentials' comment block, and never copy another app's table: TT published a wrong
photographer for three weeks that way, and our own parser did it once too. Re-derive credits from `essentials/src/lib/buildingImages.js`
and verify each author on its Commons File: page — **never copy another app's table.**

**Every Supabase call is `.schema('civic_spaces')`** — 49 of them. The default `public` schema
is not this app's data.

🔴 **The migrations are not the grant surface; the catalog is.** `public` also carries twelve views
over these same tables (fifteen in all; the other three are `users_public` and two PostGIS
views), a second route in that the `civic_spaces` schema gate does not cover: `anon` has `USAGE`
on `public`, and since 2026-11-02 `USAGE` on `civic_spaces` too — though there it reaches four
RPCs and nothing else. Five of the views (`posts`, `replies`, `slices`, `slice_members`,
`connected_profiles`) were in no applied migration, and `anon` held all seven privileges on every
one, from Supabase's default privileges rather than any `GRANT` here, with only
`security_invoker` and RLS holding them shut. `20261030000000_reconcile_public_views.sql`
revoked all twelve from `anon` on 2026-11-02; it now reaches 3 of the 15 (`users_public` and the
two PostGIS views, left alone on purpose), while `authenticated` is unchanged at 15.
🔴 The default privileges that created the problem are still in place, so the NEXT view created
in `public` arrives anon-readable exactly as these did. `npm run check:grants` reads the catalog.
`public.users_public` is deliberately left alone: it reads a `users` table this app does not own.

🔴 **"Empowered badge" names two unrelated things, and confusing them nearly shipped a design
decision (2026-12-16).** `EmpoweredBadge.tsx` is an **account-tier mark**. All nine of its call
sites gate on `tier === 'empowered'` — the tier derived from an active `empower.empowered_profiles`
row, under the live `CHECK (tier IN ('connected','inform','empowered'))` that
`AccountsExplainer.tsx` already documents in this repo. The clearest proof is `ProfileHeader.tsx`,
where the component **is one arm of a tier switch**: `TierBadge` returns it for `empowered` and a
"Connected" pill for `connected`.

⚠ **Eight of those nine call sites are live — `UserProfileCard.tsx` has NO importers** and is
tree-shaken out of the bundle entirely; none of its strings reach `dist` (measured 2026-12-16). It
is the most tempting file to cite, because it names the tier outright (`'Empowered Civic Leader'`
against `'Connected'`, line 99). Reason about live behaviour from the other eight, and run
`grep -rn UserProfileCard src` before treating anything in it as evidence.

🔴 This used to end "…and because it holds **the only raw hex in `src/`**", which was false, and
the way it was false is worth more than the sentence was. It came from a grep for two inline-style
property names in `.tsx` files only — one hit, a correct answer to that question, reported as a
claim about all of `src/`. The correction first offered was "315 hex literals across 37 files",
which is also true and also answers nothing: **206 of them are in `src/assets/tools/*.svg` and
`index.css`**, where an SVG `fill` cannot take a Tailwind class — and those 18 SVGs are **nine
light/dark pairs**, the rule being obeyed and counted as breaking it. The top `.tsx` holder,
`NeighborhoodScene`, writes `fill-[#12182A] dark:fill-[#0b0f1a]` across **30** `dark:` classes.
Scoped to component code, comments excluded, it is **56 across 17 files** (2026-12-28) — mostly
canvas `fillStyle` in `bobbits/`, which needs hex. ⚠ **A uniqueness claim needs a query that could
have found a second one**, which is never the query that found the first; and a "violations" count
that matches on syntax is a denylist in disguise — here it ranked the most carefully themed files
highest. The clause that actually warns a reader is the one above it: no importers, tree-shaken.

It is **not** part of
[`EmpoweredVote/empowered-badges`](https://github.com/EmpoweredVote/empowered-badges), which is a
separate learning product: lessons with a `KnowledgeCheck`, and a merit badge earned by passing
one (`BadgeHub`, `BadgeEarned`, a single module in `housingModuleData.ts`). **No badge has been
created there**, and no human has committed to it since 2026-12-01 — everything newer is
dependabot, so a recent push date on that repo means nothing.

The confusion is cheap to fall into and was not cheap to hold: #233 argued a contrast fix to
`EmpoweredBadge` on the premise that it would "set the visual language of an undesigned badge
system." It would not have. The mark carries a fully specified tier, and the explainer
documenting that tier sits in the same directory as the component. **Read the call sites before
reasoning about what this component means**, and never treat the two products' badges as one
system.

🟢 **The fix landed anyway, on its own merits — #233 merged 2026-12-16 as `993acf7`** — and that
is the part worth keeping: it holds contrast measurements for the star against every surface it
paints on, resolved through a canvas against rendered pixels rather than assumed from the
Tailwind scale. `text-red-500` measured **2.74:1 on `gray-700`**, under the 3:1 floor WCAG 1.4.11
sets for a graphic that carries meaning. It is now `text-brand-coral-text dark:text-brand-coral`,
whose worst surface is 3.78:1 in light and 3.28:1 in dark. A wrong premise sat on top of a real
defect, which is why the premise had to be answered rather than the PR closed.

## Talking to the rest of the platform

| Need | Source |
|---|---|
| Session / user id | `accounts-api.empowered.vote/api/auth/session` (`/api/auth/session` in dev), held in memory by `src/lib/auth.ts` |
| Compass answers, representatives | `api.empowered.vote/api/...` (`authFetch`, Bearer from memory) |
| Setting or changing an address | link out to `app.empowered.vote/settings/location` |
| Posts, replies, slices, friends, notifications | Supabase, `civic_spaces` schema |

This app **never stores a location**, and **never geocodes for a member.** Those used to be
one sentence; Phase 17 narrowed the second half and left the first intact, so read them as
two rules.

**Never stores** survives whole, and is load-bearing. The resolved **geoids** may be held for
the session (`src/lib/viewedPlace.ts`, `sessionStorage`, `cs_viewed_place`); the typed string
is never persisted, never logged by us, and never rendered back. `ResolvedPlace` has no
`name` field *at all* — the display name is looked up **from the geoid** through
`geoNames.ts`, so a call site cannot echo the input even by accident. `npm run check:place-resolve`
asserts that key set structurally, and asserts that what reaches `sessionStorage` contains
none of a sample input string.

**Never geocodes for a member** is the other half, and it is unchanged where it was ever
about members. A member's location belongs in their ev-accounts profile, where it is
validated, encrypted and sits beside its privacy controls. If a member has no jurisdiction
the fix is still, always, to send them to the accounts app — **never to add address handling
to `LocationPrompt`.** An **observer** has no profile to put an address in, which is the one
case Phase 17 added: `src/lib/placeResolve.ts` + `src/hooks/usePlaceResolve.ts`, for someone
with no account at all.

🔴 **Three obvious ways to do that are wrong, all probed live 2026-10-26.** They are named
in `placeResolve.ts`'s header too, because each is attractive enough to be re-discovered:

| Tempting | Why not |
|---|---|
| `GET /api/essentials/address-search?address=…` | Public and one call, and it violates the no-echo rule twice: the address is in the **query string**, which Render's access log records, and `matchedAddress` comes **back** in the response. Also missing the place geoid outside ev-accounts' `PLACE_LOADED_STATES` |
| Browser `fetch()` to `geocoding.geo.census.gov` | **No CORS** — reproduced in real Chromium from the real origin. `vary: Origin` with no `access-control-allow-origin`, and the `OPTIONS` 200 is an Apache `Allow:`, which a browser reads as a failed preflight. 🔴 **Node's `fetch` does not enforce CORS, so every Node probe passes and the browser still fails.** Re-check in Chromium or do not claim it |
| JSONP to the same host | Works, and executes third-party script in our origin, reproduces only the first geocoder with none of ev-accounts' NAD fallbacks, and still puts the address in a query string. Last resort, not the plan |

The accepted shape is a **body-only POST** — Render's access log records the request line, not
the body. The place-name path (`location-search` → the committed gazetteer centroid →
`coordinate-lookup`) is CORS-clean and ships today, handling no address at all. The address
path is written in full and gated behind **`VITE_PLACE_RESOLVE_URL`**, which is deliberately
**not** `VITE_SLICE_ASSIGNMENT_URL`: the two point at the same ev-accounts base, so one
switch would turn the address path on for every deployment that had configured assignment.
Unset, no address input renders. The endpoint it waits on,
`POST /api/civic-spaces/resolve`, is specified in
`.planning/phases/17-the-signed-out-arrival/ACCOUNTS-HANDOFF.md`.

🔴 One honest caveat, because the privacy copy has to respect it: **census.gov sees the
address regardless** — `onelineaddress` is a GET on every path. The member path has the same
property. So the claim is *"geocoded once and never kept"*, never *"it never leaves your
browser"*.

🔴 **`coordinate-lookup` returns no county GEOID for most of the country, and that broke
switching places until 2026-11-17.** It answers `200` with `county: null` while
`locality.county_name` still names the county — measured against the two largest places in
every state, **71 of 102** came back null, Reno, Boston, Denver, Portland, San Francisco,
New Orleans and Richmond among them. `resolveChosenPlace` treated that as a hard failure, so
~70% of cities could not be entered at all. **Asheville is one of the 31 that DO answer**,
and it was the only county fixture, so every assertion about the county leg passed on the
one case that works.

The recovery is `countyGeoidByName` — the county name joined against the gazetteer already
shipped in `public/geo/`, already loaded for the centroid, scoped to one state. `county.geoid`
stays first where it exists, so nothing that resolved before changed; where both answered they
agreed 31/31. 103 of 103 cities now resolve.

🔴 **ev-accounts closed the gap at the source on 2026-11-18**, a day after we reported it, and
`resolveChosenPlace` now tries **three** legs: `county.geoid`, then `locality.county_geoid`,
then the name join. They added `locality.county_geoid` *and* populated `county` in the same
change; verified live on `api.empowered.vote` across thirteen previously-null cities, both
fields present and agreeing every time, the three independent cities included (Baltimore
24510, St. Louis 29510, Richmond 51760). **Keep all three legs.** `county` was documented as
officials-scoped — *a county we seat officials for* — and `locality.county_geoid` as the
geometric fact; they agree today but answer different questions, and `jurisdictionGeoIds.county`
is **still** null where officials are absent (7 of 20 sampled carry it), and upstream confirmed
on 2026-11-19 that this is deliberate and documented in their own code: `county` means *a county
exists here*, `jurisdictionGeoIds.county` means *we seat county officials here*, and the latter is
never given the fallback. 🔴 They also confirmed that `county` falls back to **the same G4020 row
`locality` is built from** — one `ST_Covers` query, read twice — so leg 2 of our chain cannot
currently fire, and the two fields agreeing is **structural and proves nothing**. Never cite that
agreement as corroboration. Leg 2 stays as insurance only. The name join is dormant, not dead: it is the only leg needing nothing from
ev-accounts but a county NAME. The order is pinned by `check:place-resolve` **53**, a
source-text assertion on the hook, because the hook is not importable into the guard and the
order is the entire safety argument. `--live` now treats a null Reno county as a regression.

🔴 **That join is allowed HERE and nowhere else, and never loosened.** It is safe because a
county name is unique within its state — 3,222 entries across all 53 shards, 0 repeats,
asserted by `check:place-resolve` 49 — and because both sides come from the same Census
gazetteer, so they match byte for byte including "Doña Ana County". It must stay an **exact,
unique-match** join: Richmond **city** (51760) sits in the same state as Richmond **County**
(51159), Baltimore city beside Baltimore County, St. Louis city beside St. Louis County. A
"helpful" normalisation that case-folded or stripped `city`/`County` returns a real county
for the wrong jurisdiction — assertions 46 and 47 exist to go red for exactly that, and they
do: a deliberately sabotaged join was run against them, and 45 (Reno) still passed while 46
and 47 caught it. Never read `locality.place_name` or `locality.incorporated` instead; both
are set only for ev-accounts' `PLACE_LOADED_STATES` (NV yes, NC no — the two committed
fixtures differ on exactly that field).

## Design rules

**Beautiful is not optional.** The v3.0 redesign is the standard, and every change is judged on
both light and dark mode and on both desktop and mobile. A change that looks right in only one
of those four is not done.

- **Dark mode is class-based, and dark is the default.** `index.html` sets the `dark` class
  before first paint, reading the `ev_theme` cookie first and `localStorage['ev:color-scheme']`
  second. 🔴 **The cookie is `ev_theme`. It was `ev_color_scheme` here until 2026-10-27**, a name
  this repo alone used — essentials shipped `ev_theme` on 2026-05-05 and five other EV sites
  follow it, so a correctly built contract under the wrong name interoperated with nobody. The
  old name is still **read** for members who chose light before the rename, and never written. `prefers-color-scheme` is deliberately not consulted: only an explicit `light` opts out,
  which is why the bootstrap tests `s !== 'light'` rather than `s === 'dark'`. The cookie is
  scoped to `.empowered.vote` so the choice carries across EV subdomains — localStorage cannot,
  which is the whole reason it exists. See `src/lib/colorScheme.ts` and
  `.planning/research/ev-color-scheme-contract.md`. Never define a colour only inside a `dark:`
  variant — write the light value and the `dark:` counterpart together, every time.
- **Light-mode text runs `gray-900` / `gray-600` / `gray-500`.** `gray-400` is decoration only:
  on white it is 2.54:1, under both the 4.5:1 AA wants for text and the 3:1 for a meaningful
  icon. In dark mode `gray-500` is 3.67:1 on `gray-900` and fails too — use `gray-400` there.
  🔴 Tailwind v4 emits `oklch()`, so any contrast check that parses `getComputedStyle().color`
  as `rgb()` reports confident nonsense; resolve colours through a canvas instead — and
  **setting `fillStyle` is not resolving it.** Chromium accepts `oklch()` and hands it straight
  back from `ctx.fillStyle`, so a probe that reads `fillStyle` parses `0.446 0.03 256.802` as
  if it were RGB and reports ~1:1 for perfectly legible text. You must `fillRect` and
  `getImageData` one pixel. A ratio near 1:1, or a whole page "failing", is this bug, not a
  finding.
- 🔴 **Driving the app headless? Playwright's `colorScheme` option does nothing here.** The
  bootstrap in `index.html` ignores `prefers-color-scheme` on purpose and reads the
  `ev_theme` cookie, so a context asking for `light` still renders dark and a "four-way"
  run silently becomes two. Set the cookie on the browser context, and assert
  `documentElement.classList.contains('dark')` matches what you asked for before you shoot.
- Use the **EV brand tokens** (teal `#00657C`, coral `#FF5740`, yellow `#FED12E`) and the
  existing component vocabulary rather than inventing new colours or spacing.
- Reuse `WidgetCard` for anything sidebar-shaped, and `react-loading-skeleton` for loading
  states — match `FeedSkeleton`, do not invent a third loading style.
- Animation is `motion/react`, already used by `NotificationBell` and `SidebarMobile`.
- **The hero banner cannot be seen by clicking on localhost** without a real member's forum data
  (it needs `.env.local` — see above), so the four-way check runs against a harness: `npm run dev`, then
  `npm run shoot:banners -- --port <port>` writes light/dark x desktop/mobile PNGs to
  `banner-shots/` (gitignored). It mounts `HeroBanner` via `/banner-harness.html` with
  real `bannerFor()` output. **Look at the images** — a clean run only proves they
  decoded. Crop depends solely on the box's aspect ratio, never its pixel size, so the
  harness's narrower column crops exactly like the real feed column. It does not cover
  `AppShell`'s photoUrl/credit precedence; that still needs `scripts/shoot-app.mjs` and a token.
- 🔴 **Playwright is a global install, not a dependency — `node_modules` is the wrong place
  to look.** `shoot:banners` resolves it from `npm root -g`, so searching `node_modules` and
  concluding this repo has no headless browser is wrong; it has one, with Chromium cached.
  Import it the way that script does — `mod.chromium ?? mod.default?.chromium` — because the
  global install's export shape differs between its CJS and ESM entry points.
- **The harness is for more than screenshots, and the difference matters.** Driving the same
  page with `document.elementFromPoint()` hit-tests the real box model, which is the only way
  to catch a control that renders perfectly and cannot be clicked. PR #92 shipped a photo
  credit whose licence link sat under the content layer's `md:pb-7` padding at `z-10`: a
  `z-index` that was correct while the credit was plain text, invisible to every PNG and to
  `tsc -b`, and broken only at `md` and up, so phones looked fine. Toggle the suspect class
  off mid-run and re-test — a fix that is load-bearing will put the bug straight back.
- The `ui-ux-pro-max` skill is installed in `.claude/skills/` — worth invoking while planning
  any layout change.

The design mockups this UI was built from are not in the repo; ask Chris for them rather than
guessing at intent.

## Stack

React 19 · TypeScript · Vite 6 · Tailwind v4 (via `@tailwindcss/vite`, no config file) ·
wouter · TanStack Query · motion · `@supabase/supabase-js` ·
`react-modal-sheet` · `sonner` · `@empoweredvote/ev-ui`.

## Planning

This repo uses the GSD workflow in `.planning/` — `ROADMAP.md` at the top, then
`phases/NN-name/` with `NN-RESEARCH.md`, `NN-MM-PLAN.md` and `NN-VERIFICATION.md`.
`ROADMAP.md` lists which phases and milestones have shipped. Read the relevant phase's
research doc before changing an area — it usually records why something is the way it is.

## Real data for design work

Volunteers and designers: build on live public data, never on invented data. Fetch through the
hooks in `src/hooks/` (public API calls use `EV_API_ORIGIN` from `src/lib/evApi.ts`). If a request
fails, say so and stop; do not swap in invented data. Data no API serves yet goes in one module under
`src/mocks/` (or `devMockData.ts` for forum content) and is listed in the PR under "Data this needs
from the API". Account and user data is off-limits. Use `@empoweredvote/ev-ui` components instead of
copies. The `ev-designer` skill in EmpoweredVote/ev-ui has the index of public routes.

## Render settings live in ev-infra

This repo's Render service (`civic-spaces-frontend`) is managed by the Render Blueprint in
[`EmpoweredVote/ev-infra`](https://github.com/EmpoweredVote/ev-infra) (`render.yaml`).

- Build and start commands, rewrites, headers, custom domains, plans, cron
  schedules and build filters change **only through a PR to ev-infra**. Render
  syncs its `main` branch automatically.
- A setting changed in the Render dashboard is **undone on the next sync**.
- Env var **values** are the exception: set them in the Render dashboard. Add a
  new variable's name to ev-infra (with `sync: false`) so the record stays complete.
- Do not add a `render.yaml` to this repo. Render does not read it.
