# Subscription by road Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An admin-only "By road" section on the Dashboard showing, per main road and per cross road, how many charged doors have paid this year's subscription and how many rupees are collected and due.

**Architecture:** Two admin-only `SECURITY DEFINER` SQL functions aggregate on the server using the same paid rule as `door_status()` (a door is paid only when every charged payer has paid). A pure TypeScript module shapes the rows; a hand-drawn SVG bar component and a self-fetching card render them on the Dashboard.

**Tech Stack:** Postgres (Supabase), React 19 + Vite, node:test for `web/src/lib/*.test.ts`, the `rls-admin.sql` DB test.

**Spec:** `docs/superpowers/specs/2026-12-20-subscription-by-road-design.md`

## Global Constraints

- Zero budget, free tiers, no new dependency, no chart library: hand-drawn SVG like `web/src/pages/DonutChart.tsx`.
- Admin-only. Non-admins get 0 rows; `anon` is denied. No names and no per-person amounts anywhere in the output.
- "Paid" must equal `door_status()`: only `fee_type = 'subscription'` charges of the chosen financial year, a payer counts if their membership at the door is open or they have no membership row there; every counted charge must be fully paid. Doors with no counted charge (vacant or none) are excluded.
- A door on both a main and a cross road appears in both charts (the screen says so) and is never double-counted in any total.
- Functions follow repo rules: `security definer set search_path = public`, `is_admin()` check, `revoke execute ... from public, anon`, `grant execute ... to authenticated`, tests in `supabase/tests/rls-admin.sql`.
- Name the migration file with the version Supabase records when applied (apply, then rename).
- Branch: `feat/subscription-by-road` (already created, spec committed).

## Review Focus

- Roads spelled with different case or spacing (`7th main`, `7th  Main`) group as one road (same rule as listing categories).
- A door with no main and no cross road lands in a visible "No road on file" row, not dropped.
- A reversed payment makes that door unpaid and `collected` nets it out; an overpaid charge never makes `collected` exceed the charge or `due` go negative.
- A year with no subscription charges shows an empty-state message, not a blank chart or a crash.
- A door on both roads counts once in each chart and the page says so.

---

### Task 1: Database functions and DB tests

**Files:**
- Create: `supabase/migrations/20261220130000_road_subscription.sql` (rename to the recorded version after applying live in Task 3)
- Modify: `supabase/tests/rls-admin.sql` (add a "road_subscription" block next to the `door_status` checks near line 960, using the existing `HP*` fixtures; inside that block set roads with `update houses set main_road = ..., cross_road = ... where house_no in (...)` as the privileged role before switching role)

**Interfaces:**
- Produces:
  - `road_subscription(p_year int default null) returns table (road_kind text, road text, doors int, doors_paid int, doors_unpaid int, collected int, due int)`. `p_year` null means `current_fy()`. `road_kind` is `'main'`, `'cross'` or `'none'`; for `'none'` the single row has `road = 'No road on file'`. `collected` = sum over counted charges of `least(sum of payments on the charge, charge amount)`, `due` = sum of `greatest(charge amount - paid, 0)`, both whole rupees.
  - `road_doors(p_kind text, p_road text, p_year int default null) returns table (house_no text, paid boolean, due int)`, ordered unpaid first then `house_no`. `p_road` is matched with the same normalisation as grouping.
- Road key normalisation (both functions): `lower(btrim(regexp_replace(road, '\s+', ' ', 'g')))`. Displayed `road` is `min(btrim(regexp_replace(road, '\s+', ' ', 'g')))` over the group.

- [ ] **Step 1: Write the failing DB tests** in `rls-admin.sql`. Name each check as below and put exact values in:
  - `anon cannot execute road_subscription` and `anon cannot execute road_doors` (`'42501'`, same style as line 945).
  - As a resident (V2) and as an outsider (V3): `road_subscription()` returns 0 rows and `road_doors('main', 'x')` returns 0 rows.
  - As admin, after giving `HP1` and `HP2` main road `'7th main'` and `HP3` main road `'7TH  Main'` (note the case and double space), `HP5` no roads: `road_subscription()` has exactly one `main` row for the 7th-main group (not two, not three), with `doors = 3`.
  - `road_subscription: paid and unpaid doors per road agree with door_status`: for every row, `doors_paid` equals the count of `door_status()` rows with `sub_status = 'paid'` on that road key, and `doors_unpaid` the same for `'unpaid'` (compare across the main and cross road columns).
  - `HP1 owner paid, tenant not`: the road holding HP1 has `collected` including 1000 and `due` including 1000 from that door (assert on `road_doors`: HP1 `paid = false, due = 1000`).
  - `HP3 part paid`: `road_doors` shows HP3 `paid = false, due = 500`.
  - `reversed payment`: the door whose only payment was reversed (person `hp9`, door `HP7`) is `paid = false` with `due = 1000`.
  - `no road on file`: `road_subscription()` has exactly one `road_kind = 'none'` row whose `doors` equals the count of charged doors with neither road.
  - `a door on both roads is in both lists`: give `HP2` also `cross_road = '3rd cross'`; it appears under `main` and under `cross`, and the sum of `doors` over `main` rows plus `cross` rows plus `none` rows exceeds the distinct charged-door count by exactly the number of two-road doors.
  - `overpayment is capped`: add a payment of 5000 on HP2's charge; `collected` for HP2's road does not exceed its charged total and `road_doors` shows `due = 0`.
  - `a year with no charges`: `road_subscription(1999)` returns 0 rows.
  - Function result shape pinned with `pg_get_function_result(...)` for both functions, as the `door_status` check does (columns exactly as in Interfaces).

- [ ] **Step 2: Run** `bash scripts/db-test.sh`. Expected: FAIL (`function road_subscription() does not exist`).

- [ ] **Step 3: Implement both functions** in the migration, mirroring the paid rule in `supabase/migrations/20261218091814_door_status.sql`. Start `road_subscription` from one CTE of counted charges per door (with their paid amounts), then one of door-level paid flags, then expand each door into up to two road rows plus a `none` row, then aggregate. Both functions begin with the `is_admin()` filter in the `where` (return 0 rows otherwise), then `revoke ... from public, anon; grant ... to authenticated`. Add the line for the new functions wherever `rls-smoke.sql` lists admin-only functions if it has such a list (none needed for tables: no new table).

- [ ] **Step 4: Run** `bash scripts/db-test.sh`. Expected: `ALL ADMIN-PATH CHECKS PASSED` and `DB TESTS PASSED`.

- [ ] **Step 5: Commit** `git add supabase && git commit -m "feat: road_subscription and road_doors (admin-only)"`.

---

### Task 2: Row shaping library

**Files:**
- Create: `web/src/lib/roads.ts`
- Test: `web/src/lib/roads.test.ts`

**Interfaces:**
- Consumes: the row shapes returned by Task 1 (`RoadRow`, `RoadDoor` below mirror them).
- Produces (all pure, exported from `web/src/lib/roads.ts`; there is deliberately no grand-total helper, because summing road rows double-counts doors on two roads):
  - `type RoadRow = { road_kind: 'main' | 'cross' | 'none'; road: string; doors: number; doors_paid: number; doors_unpaid: number; collected: number; due: number }`
  - `type RoadDoor = { house_no: string; paid: boolean; due: number }`
  - `type RoadGroups = { main: RoadRow[]; cross: RoadRow[]; none: RoadRow | null }`
  - `groupRoads(rows: RoadRow[]): RoadGroups`: splits by kind; each list sorted by `doors_unpaid` descending, then `road` ascending using `localeCompare(b, 'en', { numeric: true })` so `2nd main` sorts before `10th main`; ties never reorder randomly.
  - `percentPaid(row: Pick<RoadRow, 'doors' | 'doors_paid'>): number`, whole percent, 0 when `doors` is 0.
  - `roadSummary(row: RoadRow): string`, e.g. `"7th main: 12 of 20 doors paid, Rs 12,000 collected, Rs 8,000 due"` using `formatRupees` from `web/src/lib/dashboard.ts`.

- [ ] **Step 1: Write failing tests** in `roads.test.ts` (import from `./roads.ts`, `node:test` style like `funds.test.ts`):
  - `groupRoads splits by kind and puts the road with most unpaid doors first`: main rows `"7th main"` (unpaid 2), `"2nd main"` (unpaid 9), `"10th main"` (unpaid 9) come out as `2nd main`, `10th main`, `7th main` (ties by numeric-aware name); a cross row in the same input lands in `cross` only.
  - `groupRoads keeps the none row apart and returns null when absent`.
  - `percentPaid` is 60 for 12 of 20, 0 for 0 doors, 100 for 5 of 5, and rounds 1 of 3 to 33.
  - `roadSummary` produces exactly `"7th main: 12 of 20 doors paid, Rs 12,000 collected, Rs 8,000 due"` for that input (check the exact `formatRupees` output format in `dashboard.test.ts` and match it).
  - `groupRoads on an empty list` returns empty lists and `none: null`.

- [ ] **Step 2: Run** `cd web && npm test`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement** the types and functions in `roads.ts` per the Interfaces block.
- [ ] **Step 4: Run** `cd web && npm test`. Expected: all pass.
- [ ] **Step 5: Commit** `git add web/src/lib && git commit -m "feat: road row shaping helpers"`.

---

### Task 3: Chart, card, Dashboard wiring, live apply and deploy

**Files:**
- Create: `web/src/pages/RoadBars.tsx` (SVG chart), `web/src/pages/RoadsCard.tsx` (fetching, year select, drill-down)
- Modify: `web/src/pages/Dashboard.tsx` (render `<RoadsCard years={...} />` after `CollectionsTab`), `web/src/pages/dashboard.css` (bar styles using existing `--good`, `--bad`, `--muted` variables)

**Interfaces:**
- Consumes: `groupRoads`, `percentPaid`, `roadSummary`, `RoadRow`, `RoadDoor` from Task 2; `road_subscription`, `road_doors` from Task 1; `YearCollection` (`year`) from `web/src/lib/dashboard.ts` for the year list.
- Produces:
  - `RoadBars({ title, rows, onPick }: { title: string; rows: RoadRow[]; onPick: (row: RoadRow) => void })`: one horizontal stacked bar per road (paid in the `good` tone, not paid in the `bad` tone), road name left, `"paid/doors"` and `"Rs due"` right; each bar is a `<button>` with `aria-label={roadSummary(row)}`; the SVG carries `role="img"` with an `aria-label` summary like `DonutChart`; empty `rows` renders nothing.
  - `RoadsCard({ years }: { years: number[] })`: a section titled "Subscription by road" with a year `<select>` (first option "This year" = `p_year` null, then the given years descending), the main-roads chart, the cross-roads chart, the "No road on file" row, the note "A door on both a main and a cross road is counted in both.", and a door list for the picked road below the charts (door number linking to `/door?no=<house_no>&tab=subscription`, "Paid" or "Rs <due> due"). Loading, error-with-retry and empty states ("No subscription charges for this year.") follow the patterns in `CollectionsTab.tsx` / `useDashboard.ts`. Data lives in component state only, never stored.

- [ ] **Step 1: Build `RoadBars.tsx` and `RoadsCard.tsx`** per the Interfaces block; wire into `Dashboard.tsx` passing `collections.map((c) => c.year)`.
- [ ] **Step 2: Verify locally** `cd web && npm test && npm run lint && npm run build`. Expected: tests pass, no new lint errors, build succeeds.
- [ ] **Step 3: Ask Vinay for the go-ahead to apply the migration live.** On yes: apply it to Supabase project `kdkdwvyqowxfpwpqpwxi` (project_id passed explicitly), read back `list_migrations`, rename the file to the recorded version, and confirm `anon` cannot execute both functions with `has_function_privilege`.
- [ ] **Step 4: Check in the browser as an admin** (Chrome, `https://nb14-rwa.pages.dev` after deploy, or `npm run dev` against live): the card loads, the year select changes the numbers, tapping a road lists its doors, a door link opens the door page. Cross-check one road's "paid" count against the Directory's green doors for that road.
- [ ] **Step 5: Commit, merge to `main` (no-ff), push, and run `node scripts/deploy.mjs`.** Expected: "live site serves" the new build. Update `CLAUDE.md`'s subscription-colours bullet with one line pointing to the spec only if Vinay agrees.
