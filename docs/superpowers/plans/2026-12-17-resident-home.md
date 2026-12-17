# Resident Home Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A signed-in resident lands on their own home (subscription due first, per door) and cannot read any other door's status, names, heads or roads, by UI or by direct RPC.

**Architecture:** Tighten two Postgres functions (`household_cards()` admin-only, `household_detail()` own-door-or-admin), then move the UI: `/` becomes Home for verified accounts, the Households list moves to admin-only `/households`, `/door` is limited to the caller's doors for non-admins.

**Tech Stack:** React + Vite + react-router (web), Supabase Postgres functions, `node:test` for `web/src/lib/*.test.ts`, `bash scripts/db-test.sh` for SQL tests.

**Spec:** `docs/superpowers/specs/2026-12-17-resident-home-design.md`

## Global Constraints

- Free tiers only; no new services. Resource scope: Supabase `kdkdwvyqowxfpwpqpwxi`, Cloudflare `nb14-rwa`, GitHub `nb14rwa-rv/rwa-community-app`.
- Never grant table or function privileges to `anon`. Recreated functions keep `revoke execute ... from public, anon; grant execute ... to authenticated`.
- Migration file is named with the version Supabase records when applied. **Do not apply to the live project in this plan**; apply it and deploy the web change together at ship time, after the year's payments are entered (`CLAUDE.md`). Applying earlier would blank the old Households list for residents while the old web build is still live.
- `household_fees` and `can_view_house_fees` already restrict amounts to own door or admin; do not change them.
- Public door lookup, Directory (Services, People), invites and `redeem_invite` are untouched.

## Review Focus

1. A resident calls `household_cards()` directly: must get zero rows. (Task 1 test.)
2. A resident calls `household_detail('<other door>')`: zero rows; own door still full detail. (Task 1 test.)
3. A household with several sites (`my_house_nos()` returns more than one): Home shows one subscription section per door. (Task 3, by construction over `me.houses`.)
4. Resident opens an old bookmark `/door?no=<other door>`, `/me` or `/households`: lands on `/`, never an error or blank page. (Tasks 2 and 4 tests.)
5. Admin with no door of their own: `/` sends them to `/households`, nav has no Home. (Tasks 2 and 4 tests.)

---

### Task 1: Restrict the two functions (database)

**Files:**
- Create: `supabase/migrations/20261216110414_resident_home_privacy.sql`
- Modify: `supabase/tests/rls-admin.sql` (section "household_cards / household_detail", about lines 935-1037, plus any later assertion that relied on a non-admin reading another door)

**Interfaces:**
- Produces: `household_cards()` returns rows only when `is_admin()`; `household_detail(p_house_no text)` returns rows only when `is_admin()` or `p_house_no in (select my_house_nos())`. Signatures and return columns unchanged.

- [ ] **Step 1: Write the failing tests** in `rls-admin.sql`, in the existing V2 ("another resident") block, replacing its assertions (lines ~951-1001):
  - `'resident gets 0 rows from household_cards'`: `(select count(*) from household_cards()) = 0`
  - `'resident gets 0 rows from household_detail of another door'`: `(select count(*) from household_detail('HP1')) = 0`
  - Delete the resident-view assertions that can no longer be reached (head_name, names, phones filtering, listed, hidden head, "another resident hides age…", "lists only confirmed", "head first, only directory phones").
  - Move to the admin (A1) block, unchanged in expectation: the `sub_status` assertions (HP1 unpaid, HP2 paid, HP3 unpaid, HP8 none, HP9 unpaid, HP5 none, HP6 none, HP7 unpaid), `'household_cards exposes no amount column…'`, `'roads come through'`, `'a house with neither road returns both null'`, `'household_cards returns one row per house'` (= `:houses_total`). If the admin variant of `'phones is an empty array, never null'` (HP5) fails because admin sees unconfirmed phones, drop it rather than bend it.
  - Keep the V1 (household member) block and the outsider (V3) block as they are.

- [ ] **Step 2: Run to confirm failure**: `bash scripts/db-test.sh`. Expected: the two new resident assertions FAIL (resident still gets rows).

- [ ] **Step 3: Write the migration.** `create or replace function household_cards()` with the body of `20261215064637_household_cards_sub_status.sql` and one change: final `where` becomes `where v.adm`. `create or replace function household_detail(text)` with the body of `20261211120417_home_page_functions.sql` and two changes: `ok` becomes `(is_admin() or p_house_no in (select my_house_nos()))`, and the unreachable `(p.confirmed and not p.hidden_from_directory)` branch is dropped from the final `where` (leaving `v.ok and p.house_no = p_house_no`). Restate `revoke execute ... from public, anon; grant execute ... to authenticated` for both. Header comment cites the spec.

- [ ] **Step 4: Run** `bash scripts/db-test.sh`. Expected: all pass. Any other `rls-admin.sql` assertion that fails because it read `household_cards`/`household_detail` as a non-admin (e.g. near lines 1828, 1853, 1912, 2037): run it as admin, or assert zero rows if it is about privacy. Do not weaken an assertion to make it pass.

- [ ] **Step 5: Commit** `git add supabase/migrations/20261216110414_resident_home_privacy.sql supabase/tests/rls-admin.sql` — "feat: residents can no longer read other doors' cards or details".

---

### Task 2: Navigation and door access rules (pure logic)

**Files:**
- Modify: `web/src/lib/nav.ts`, `web/src/lib/nav.test.ts`
- Create: `web/src/lib/doorAccess.ts`, `web/src/lib/doorAccess.test.ts`

**Interfaces:**
- Produces: `navItems(o: { verified: boolean; isAdmin: boolean }): NavItem[]` (same signature). `canOpenDoor(me: { isAdmin: boolean; houses: string[] }, houseNo: string): boolean`.
- `isActive` unchanged.

- [ ] **Step 1: Write failing tests.**
  - `nav.test.ts` (replace the old label tests): verified resident → `['Home', 'Directory']`; admin not verified → `['Households', 'Directory', 'Dashboard', 'Admin']`; admin and verified → `['Home', 'Households', 'Directory', 'Dashboard', 'Admin']`; unverified non-admin → `[]`. `isActive`: for a verified non-admin, Home is active at `/` and `/door`, not `/directory`; for an admin, Households is active at `/households` and `/door`, Home only at `/`; Directory only at `/directory`.
  - `doorAccess.test.ts`: admin may open any door; resident may open a door in `houses`, not one outside it, not `''`; comparison is exact (`'91A'` vs `'91'` differ).

- [ ] **Step 2: Run** `cd web && npm test`. Expected: new tests FAIL.

- [ ] **Step 3: Implement.** `nav.ts`: Home item `{ to: '/', label: 'Home', icon: 'house', end: true, match: verified && !isAdmin ? ['/', '/door'] : ['/'] }` shown when `verified`; Households item `{ to: '/households', label: 'Households', icon: 'users', match: ['/households', '/door'] }` shown when `isAdmin`; Directory, Dashboard, Admin as today. `doorAccess.ts`: `canOpenDoor` as specified.

- [ ] **Step 4: Run** `cd web && npm test`. Expected: PASS.

- [ ] **Step 5: Commit** `git add web/src/lib/nav.ts web/src/lib/nav.test.ts web/src/lib/doorAccess.ts web/src/lib/doorAccess.test.ts` — "feat: resident and admin navigation, door access rule".

---

### Task 3: Home page with subscription due first

**Files:**
- Modify: `web/src/pages/Home.tsx`
- Create: `web/src/pages/DoorDue.tsx`

**Interfaces:**
- Consumes: `useHouseholdFees(houseNo)` (`web/src/lib/useHouseholdFees.ts`), `SubscriptionTab` (`fees`, optional `isAdmin`, `phones`), `Me` from `lib/session.ts`.
- Produces: `DoorDue({ houseNo }: { houseNo: string })` renders a section headed `Door {houseNo}` containing `<SubscriptionTab fees={...} />` and a link "Family and details" to `/door?no={houseNo}&tab=family`. `Home({ me })` keeps its signature.

- [ ] **Step 1: Implement `DoorDue.tsx`** (loads fees with `useHouseholdFees`, imports `./subscription.css`). Mount it keyed by `houseNo` as `HouseholdDetail` does.

- [ ] **Step 2: Rework `Home.tsx`** order: (1) one `<DoorDue>` per entry of `me.houses`, in the array's order; (2) Notices (unchanged); (3) "My household" people list (unchanged); (4) the anonymous-account "Add Google" card (unchanged). Remove the old "Fees" section and its `my_fee_status` call and `Fee` type: the subscription card replaces it.

- [ ] **Step 3: Verify** `cd web && npm run lint && npm run build`. Expected: both clean.

- [ ] **Step 4: Commit** `git add web/src/pages/Home.tsx web/src/pages/DoorDue.tsx` — "feat: Home shows subscription due per door first".

---

### Task 4: Routes, redirects and back link

**Files:**
- Modify: `web/src/App.tsx`, `web/src/pages/HouseholdDetail.tsx`

**Interfaces:**
- Consumes: `canOpenDoor` (Task 2), `Home` (Task 3), `Households` (unchanged page).

- [ ] **Step 1: Edit routes in `App.tsx`:**
  - `/`: verified → `<Home me={me} />`; admin without door → `<Navigate to="/households" replace />`; otherwise `<NeedsInvite me={me} />`.
  - `/households`: `me.isAdmin ? <Households /> : <Navigate to="/" replace />`.
  - `/door`: element is a small `DoorRoute` (same file) reading `no` from `useSearchParams`; renders `<HouseholdDetail isAdmin={me.isAdmin} />` when `canOpenDoor(me, no)`, else `<Navigate to="/" replace />`.
  - `/me`: `<Navigate to="/" replace />` (old bookmarks).
  - `/directory`, `/dashboard`, `/admin`: unchanged.
  - `const wide = pathname === '/households'` (the wide layout belonged to the Households grid).

- [ ] **Step 2: `HouseholdDetail.tsx`:** the back link goes to `/households` labelled "Back to households" for admins and `/` labelled "Back to home" for residents (use the existing `isAdmin` prop).

- [ ] **Step 3: Verify:** `cd web && npm test && npm run lint && npm run build`. Then run the app (`npm run dev`, `run` skill) and check as far as a local session allows: `/me` and `/households` redirect when signed in as a non-admin; `/door?no=<other door>` redirects to `/`. A real resident session needs Google or an invite, so if none is available locally, say so and leave the check to the post-deploy list below.

- [ ] **Step 4: Commit** `git add web/src/App.tsx web/src/pages/HouseholdDetail.tsx` — "feat: resident Home at /, Households admin-only, door access limited".

---

### Task 5: Docs

**Files:**
- Modify: `CLAUDE.md`, `docs/superpowers/specs/2026-12-15-subscription-badges-design.md`, `docs/superpowers/specs/2026-12-17-resident-home-design.md`

- [ ] **Step 1: `CLAUDE.md`:** rewrite the "Subscription badges" bullet: badges now show only to admins in the Households list (`/households`); residents see only their own doors' amounts on Home (`household_fees`); decided 2026-12-17, see the new spec; keep "do not deploy the web change until the year's payments are entered".

- [ ] **Step 2: Old spec:** add a first line "Superseded 2026-12-17 for residents by `2026-12-17-resident-home-design.md`: only admins see badges."

- [ ] **Step 3: New spec corrections:** (a) the "one card per door" open item is settled: a person has one `house_no`, and `my_house_nos()` already returns every site sharing the household, so `me.houses` is the list of doors; (b) profile-gap prompts stay in the Family tab; Home links to it rather than moving them.

- [ ] **Step 4: Commit** `git add CLAUDE.md docs/superpowers/specs/2026-12-15-subscription-badges-design.md docs/superpowers/specs/2026-12-17-resident-home-design.md` — "docs: badges are admin-only, resident home decided".

---

## Ship checklist (not part of the tasks; Vinay decides when)

1. Year's payments entered. 2. Apply the migration to `kdkdwvyqowxfpwpqpwxi`, rename the file to the recorded version. 3. Merge, then `node scripts/deploy.mjs`. 4. On a phone as a resident: lands on subscription due; Directory works; `/door?no=<other>` bounces home. As admin: Households with badges still there.
