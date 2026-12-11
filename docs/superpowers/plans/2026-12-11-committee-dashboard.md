# Committee Dashboard (round 1: Overview + Collections) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An admin-only `/dashboard` page with an Overview tab (membership and door donuts, headline numbers) and a Collections tab (paid vs unpaid by year, longest-overdue doors, WhatsApp reminder drafts).

**Architecture:** Three read-only SECURITY DEFINER SQL functions return aggregates only, and return zero rows unless `is_admin()`. A hook loads them into component state (never stored). Charts are hand-written SVG/CSS, no chart library.

**Tech Stack:** Postgres/Supabase RPC, React 19 + Vite + TS, node:test.

**Spec:** `docs/superpowers/specs/2026-12-11-committee-dashboard-design.md` (read it first; its "Constraints and rulings" bind this plan).

## Global Constraints
- No new tables in this round, so no new RLS or table grants. New functions: `revoke execute ... from public, anon` then `grant execute ... to authenticated`, exactly as in `supabase/migrations/20261211160102_subscription_fees.sql`.
- Every function is `language sql stable security definer set search_path = public` and returns zero rows unless `is_admin()` (approved, in-term committee role except `auditor`). Auditors get nothing in round 1.
- The browser never receives names or amounts. The overdue list returns door numbers and years only.
- Free tiers, MIT, no new npm dependencies, no chart library.
- Fee years are the integer financial-year start (2021 = 2021-22). Use `fyLabel` from `web/src/lib/fees.ts`. Subscription charges only (`fee_type = 'subscription'`).
- Count only charges whose person has an active membership at that door (`rwa_memberships.ended_on is null`), the same rule as `household_fees`.
- Overdue ranking uses years 2021 to 2024 only (defaults of the function); the page says why. Charts show all six years.
- Never persist dashboard data: new web files go into the banned-word list in `web/src/lib/no-persistence.test.ts` (no `localStorage`, `sessionStorage`, `indexedDB`, `caches.`, `voter`).
- Never stage unrelated uncommitted files (`web/index.html`, `web/src/index.css`, `web/vite.config.ts`, `scripts/make-icons.py`, `web/public/icons/`, `docs/`, `.playwright-mcp/`, `.superpowers/`). Stage by explicit path.
- Do not apply anything to the live Supabase project, do not call Supabase MCP tools, and never read `seed-data/`. Only the controller does live steps (Task 5).
- Commit trailer, after a blank line: `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_0157baojPgarEJQGQHZFbFkj`.

## Review Focus
- A non-admin (resident, auditor, anon, expired-term or unapproved committee member) gets zero rows from all three functions, never an error that leaks data.
- Empty data (no charges, zero doors, null recorded-until) renders without `NaN`, `Infinity`, division by zero or a broken chart.
- The group WhatsApp draft never contains a door number or a name (it would reveal who owes to 373 members). Per-door text is for one-to-one sending and says so.
- A long overdue list is capped (default 100) and the page says "showing N of M".
- Charts convey values in text (not colour alone) and have an accessible name.

---

### Task 1: Dashboard SQL functions and tests

**Files:**
- Create: `supabase/migrations/20261212000200_committee_dashboard.sql` (placeholder version; the controller renames it when applying live)
- Modify: `supabase/tests/rls-smoke.sql`, `supabase/tests/rls-admin.sql`

**Interfaces:**
- Produces (all `authenticated` only):
  - `dashboard_overview()` returns one row `(members_lm int, members_am int, doors_total int, doors_occupied int, doors_vacant int, doors_unknown int, doors_disputed int)`. Members count `rwa_memberships` with `ended_on is null` by `type` ('LM'/'AM'); doors count `houses` by `status`.
  - `dashboard_collections()` returns rows `(year int, charged int, paid int)`, one per year that has subscription charges, ordered by year. `paid` counts charges whose payments sum to at least the charge amount.
  - `dashboard_overdue_doors(p_limit int default 100, p_from_year int default 2021, p_to_year int default 2024)` returns `(house_no text, owed_years int[], total_doors int)`: per door, the sorted years in the range with an unpaid active-member charge; only doors with at least one; ordered by `cardinality(owed_years)` desc then `house_no`; at most `p_limit` rows; `total_doors` is the count before the limit (`count(*) over ()`).

- [ ] **Step 1: Write failing tests.** In `rls-smoke.sql` (resident c1) assert each of the three functions returns zero rows (`select count(*) from dashboard_overview()` etc.) and that `has_function_privilege('anon', 'dashboard_overview()'::regprocedure, 'execute')` is false for all three signatures. In `rls-admin.sql` (new numbered section after section 5, using the existing `t.ok` helper and seeded users `:A1` admin, `:A3` auditor, `:C1` resident, plus the existing fee seed in section 4): as `:A1` assert `dashboard_overview()` returns exactly one row with `doors_total = (select count(*) from houses)` and `members_lm + members_am = (select count(*) from rwa_memberships where ended_on is null)`; assert `dashboard_collections()` totals (`sum(charged)`, `sum(paid)`) equal values computed directly from `fee_charges`/`payments` as admin; assert `dashboard_overdue_doors()` rows carry only years inside 2021..2024 and `total_doors` equals the row count when under the limit, and `dashboard_overdue_doors(1)` returns one row with `total_doors` unchanged; insert one unpaid 2022 subscription charge for an active member at a door so the overdue list is non-empty and assert that door appears with 2022 in `owed_years`. As `:A3` (auditor) and `:C1` assert zero rows from all three. Run `bash scripts/db-test.sh` and see the new assertions fail (functions missing).
- [ ] **Step 2: Implement the migration** with the three signatures above plus the revoke/grant lines.
- [ ] **Step 3: Run `bash scripts/db-test.sh`** until it passes with all existing assertions intact.
- [ ] **Step 4: Commit** (`Add committee dashboard read functions`).

---

### Task 2: Pure helpers

**Files:**
- Create: `web/src/lib/dashboard.ts`, `web/src/lib/dashboard.test.ts`
- Modify: `web/src/lib/no-persistence.test.ts` (add only `src/lib/dashboard.ts`; that test reads each listed file, so a file is added to the list by the task that creates it: Task 3 adds `src/lib/useDashboard.ts`, `src/pages/Dashboard.tsx`, `src/pages/DonutChart.tsx`; Task 4 adds `src/pages/CollectionsTab.tsx`)

**Interfaces:**
- Produces in `dashboard.ts` (import `fyLabel` and `formatDate` from `./fees.ts`; `.ts` extensions in imports):
  - Types `Overview`, `YearCollection`, `OverdueDoor` mirroring the SQL columns exactly (snake_case field names).
  - `percent(part: number, whole: number): number` — integer percent rounded half up; `0` when `whole <= 0`; clamped 0 to 100.
  - `donutSlices(values: number[]): { start: number; length: number }[]` — fractions of one full turn; empty array when the total is `<= 0`; negative or non-finite values count as 0; lengths sum to 1.
  - `reminderForGroup(opts: { fromYear: number; toYear: number; recordedUntil: string | null }): string` — generic reminder for the WhatsApp group. It must not take or contain any door number or name.
  - `reminderForDoor(door: string, years: number[]): string` — one-to-one text that names the door and lists each year with `fyLabel`.
- [ ] **Step 1: Write failing tests** (`dashboard.test.ts`, node:test): `percent(49,134)===37`, `percent(0,0)===0`, `percent(5,0)===0`, `percent(3,2)===100`; `donutSlices([0,0])` is `[]`, `donutSlices([1,1,2])` gives starts `0, .25, .5` and lengths `.25, .25, .5`, `donutSlices([-1,2])` treats -1 as 0; `reminderForGroup` output contains `fyLabel(2021)` and `fyLabel(2024)`, contains `Payments recorded up to 30 Nov 2025` when given `'2025-11-30'`, omits that sentence when null, and matches no `/\bdoor\s*\d/i`; `reminderForDoor('88', [2021, 2023])` contains `88`, `2021-22` and `2023-24` and the words `one-to-one`. Run `cd web && npm test` and see them fail.
- [ ] **Step 2: Implement** the helpers; copy is plain, polite, English, and tells residents to open the app's RWA subscription tab for their amount and QR. Run tests until they pass; `npm run build` and `npm run lint` clean (the known Admin.tsx warning only).
- [ ] **Step 3: Commit** (`Add dashboard helpers`).

---

### Task 3: Data hook, page shell, Overview tab, route and nav

**Files:**
- Create: `web/src/lib/useDashboard.ts`, `web/src/pages/Dashboard.tsx`, `web/src/pages/DonutChart.tsx`, `web/src/pages/dashboard.css`
- Modify: `web/src/App.tsx` (route + nav), `web/src/lib/no-persistence.test.ts` (add the three Task 3 files listed in Task 2)

**Interfaces:**
- Consumes: Task 1 RPCs, Task 2 types and helpers.
- Produces: `useDashboard()` returns `{ status: 'loading' | 'ready' | 'error', error: string | null, overview: Overview | null, collections: YearCollection[], overdue: OverdueDoor[], recordedUntil: string | null, retry: () => void }`. It calls `dashboard_overview`, `dashboard_collections`, `dashboard_overdue_doors` and `fees_recorded_until` in parallel and keeps results in state only; follow the structure of `web/src/lib/useHouseholdFees.ts` (cancelled flag, retry). `DonutChart` props: `{ title: string; slices: { label: string; value: number }[] }` renders an SVG ring (stroke-dasharray from `donutSlices`), a centre total, `role="img"` with an `aria-label` that lists every label and value, and a visible legend that repeats the values as text.
- [ ] **Step 1:** Implement `useDashboard`. Treat an empty `overview` array as "no access" (`overview: null`, status `ready`).
- [ ] **Step 2:** Implement `Dashboard.tsx`: heading "Dashboard", tab bar (`role="tablist"`: Overview, Collections; `?tab=` search param like `HouseholdDetail.tsx`; reuse the `.tabs`/`.tab` styles by importing `./subscription.css`), loading, error with retry, and a "You don't have access" message when `overview` is null after loading. A line "Payments recorded up to <formatDate>" when `recordedUntil` exists. Overview tab: four headline tiles (members, life members, tenants, doors) and two donuts: membership (LM / tenants) and door status (occupied / vacant / unknown / disputed). Use `--good`, `--accent`, `--muted`, `--bad` CSS variables for slice colours via classes in `dashboard.css`; every number also appears as text.
- [ ] **Step 3:** In `App.tsx` add `<Route path="/dashboard" element={me.isAdmin ? <Dashboard /> : <Navigate to="/" />} />` and an admin-only `<NavLink to="/dashboard">Dashboard</NavLink>` before Admin. The Collections tab renders a placeholder until Task 4.
- [ ] **Step 4:** `cd web && npm test && npm run build && npm run lint`. Commit (`Add dashboard page with overview tab`).

---

### Task 4: Collections tab

**Files:**
- Create: `web/src/pages/CollectionsTab.tsx`
- Modify: `web/src/pages/Dashboard.tsx`, `web/src/pages/dashboard.css`, `web/src/lib/no-persistence.test.ts` (add `src/pages/CollectionsTab.tsx`)

**Interfaces:**
- Consumes: `useDashboard()` state from Task 3 (pass `collections`, `overdue`, `recordedUntil` as props), `percent`, `reminderForGroup`, `reminderForDoor`.
- [ ] **Step 1:** Paid-vs-unpaid chart: one row per year in `collections`, label `fyLabel(year)`, a horizontal bar whose paid and unpaid widths come from `percent`, and text `paid / charged (NN%)` beside it. A note under the chart: "Years 2025-26 and 2026-27 look low because receipts after <formatDate(recordedUntil)> are not loaded yet." (omit the date part when null). Empty `collections` shows "No fee records yet." and no chart.
- [ ] **Step 2:** Overdue list: heading "Longest overdue doors (2021-22 to 2024-25)" and a sentence that later years are left out until newer receipts are loaded. Each row: door number linking to `/door?no=<encoded>&tab=subscription`, the owed years as `fyLabel` text, and a "Copy reminder" button that copies `reminderForDoor` using `navigator.clipboard.writeText` (on failure show the text in a read-only textarea so it can be copied by hand). Show "Showing N of M doors" using `total_doors`. Empty list shows "No overdue doors in these years."
- [ ] **Step 3:** A "Group reminder" card with the `reminderForGroup` text (years 2021 to 2024 and `recordedUntil`), a Copy button as above, and the sentence "Door numbers are never put in the group message." Buttons are at least 44px tall; no colour-only meaning.
- [ ] **Step 4:** `cd web && npm test && npm run build && npm run lint`; then load the page against a running dev server only if sign-in is possible, otherwise rely on tests. Commit (`Add dashboard collections tab`).

---

### Task 5: Apply and verify live (controller only, gated)

- [ ] **Step 1:** Ask Vinay for a go-ahead, naming the migration file and the project `kdkdwvyqowxfpwpqpwxi`. Apply it with the Supabase MCP `apply_migration` using the file's exact SQL; confirm the recorded version with `list_migrations`; rename the file to `<version>_committee_dashboard.sql` and commit the rename.
- [ ] **Step 2:** With `execute_sql`, confirm the three functions exist, are `security definer`, `anon` cannot execute them and `authenticated` can.
- [ ] **Step 3:** Vinay opens `/dashboard` as admin and checks both tabs against the known counts (189 members: 181 LM + 8 tenants; 562 doors: 82 vacant; fees 2021 to 2026 charged 128/134/133/134/134/134). Report any mismatch.
- [ ] **Step 4:** Report round 1 done; round 2 (Follow-up board with its own table) needs its own design review.
