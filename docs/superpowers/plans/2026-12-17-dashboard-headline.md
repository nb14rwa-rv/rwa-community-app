# Dashboard Headline and Rupee Collections Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give admins a six-tile headline row (money first) served by one atomic database function, rupee-based collections bars, and a staleness warning that stops old data looking like bad news.

**Architecture:** One new admin-only SECURITY DEFINER function `dashboard_headline()` returns a single row; `dashboard_collections()` gains rupee columns. A pure helper in `web/src/lib/dashboard.ts` turns the headline row into tile view-models (so the staleness and formatting rules are unit-tested), and `Dashboard.tsx` / `CollectionsTab.tsx` just render them.

**Tech Stack:** Postgres (Supabase), React + Vite + TypeScript, `node:test`, hand-written SVG/CSS (no chart library).

**Spec:** `docs/superpowers/specs/2026-12-17-dashboard-headline-design.md` (also read `2026-12-11-committee-dashboard-design.md` for the existing gating pattern).

## Global Constraints

- Supabase project ref `kdkdwvyqowxfpwpqpwxi`, passed explicitly as `project_id` on every Supabase MCP call. Never list or switch projects.
- Every dashboard function: `security definer`, `set search_path = public`, returns zero rows unless `is_admin()`, `revoke execute ... from public, anon`, then `grant execute ... to authenticated`. Never grant to `anon`.
- Charges count only for an active member: `exists (select 1 from rwa_memberships m where m.person_id = fc.person_id and m.house_no = fc.house_no and m.ended_on is null)` and `fee_type = 'subscription'`. Paid = `coalesce(sum(payments.amount) where charge_id = fc.id, 0)` (reversals are negative rows, so they net out).
- Financial year is April to March: `current_fy()` already exists; `2026` means 2026-27. Label with `fyLabel()`.
- Stale threshold is 30 days, one constant (`STALE_AFTER_DAYS`) in `web/src/lib/dashboard.ts`.
- Outstanding covers FY `OVERDUE_FROM` (2021) up to `fy_year - 1`; the current FY is shown separately.
- Rupee text is `Rs <number>` with Indian digit grouping (`Rs 4,68,000`), matching existing copy ("Rs 500").
- Money is shown to admins only as aggregates. No per-resident or per-door amounts on the dashboard.
- No chart library; every value also appears as text (not colour alone); reuse CSS variables (`--good`, `--bad`, `--warn`, `--muted`, `--accent`).
- A migration file is named with the version Supabase records when it is applied (see Task 1, last step).
- No auditor access, no new tables (so no new RLS/grant lines are needed).
- Do not commit or deploy unless Vinay asks. Work on a new branch `feat/dashboard-headline` created from `main` (the current branch holds unrelated work). Deploy is blocked until the year's payments are entered.

## Review Focus

1. No payment has ever been recorded (`max(paid_on)` is null): `days_stale` is null, and the Collected tile reads "No payments entered", not NaN or a percentage.
2. Current FY has zero charges (`fy_billed = 0`): no divide-by-zero, tile says "No charges yet".
3. A reversed payment: collected and outstanding both net it out (a reversal must not make collected exceed billed or outstanding go negative).
4. A charge whose membership has ended (`ended_on` set) is excluded from every rupee figure and from `outstanding_doors`.
5. Resident, auditor and anon callers get nothing from `dashboard_headline()` or the changed `dashboard_collections()`.

---

### Task 1: Database — `dashboard_headline()` and rupee columns

**Files:**
- Create: `supabase/migrations/<version>_dashboard_headline.sql` (use a placeholder timestamp later than `20261215110523` while developing; renamed in the last step)
- Modify: `supabase/tests/rls-admin.sql` (new section `5c` right after the section 5b admin assertions, before the auditor/resident dashboard asserts, reusing the 5b fixture and `:A1` admin)
- Modify: `supabase/tests/rls-smoke.sql` (extend the existing dashboard block near line 127)

**Interfaces:**
- Produces `dashboard_headline() returns table (fy_year int, fy_billed int, fy_collected int, outstanding_rupees int, outstanding_doors int, last_payment_on date, days_stale int, doors_nonvacant int, doors_with_member int, people_total int, people_signed_in int, signups_7d int, doors_with_head int, pending_listings int, pending_claims int, stale_invites int, needs_you int)`.
- Produces `dashboard_collections() returns table (year int, charged int, paid int, billed_rupees int, collected_rupees int)`. Existing columns keep their meaning and order.

Definitions the SQL must follow:
- `fy_year = current_fy()`; `fy_billed`/`fy_collected` sum charge amount and paid amount for subscription charges of that year (active members only).
- `outstanding_rupees` = sum of `amount - paid` where that is `> 0`, years `2021 .. fy_year - 1`; `outstanding_doors` = distinct `house_no` of those charges.
- `last_payment_on = max(payments.paid_on)`; `days_stale = current_date - last_payment_on` (null when no payments).
- `doors_nonvacant` = houses with status `<> 'vacant'`; `doors_with_member` = those with at least one active `rwa_memberships`; `doors_with_head` = non-vacant doors present in `house_heads` with `confirmed`.
- `people_signed_in` = people with `user_id is not null`; `signups_7d` = `auth.users` with `created_at >= now() - interval '7 days'`.
- `pending_listings` = `business_listings.status = 'pending'`; `pending_claims` = `house_claims.status = 'pending'`; `stale_invites` = `person_invites` with `redeemed_at is null and revoked_at is null and expires_at < now()`; `needs_you` = their sum.

- [ ] **Step 1: Write the failing tests.** In `rls-admin.sql` section 5c (as `:A1`), assert: (a) one row, and `doors_nonvacant + (count of vacant houses) = count(houses)`; (b) `fy_billed`/`fy_collected` equal hand-written sums over `fee_charges`/`payments` for `current_fy()`; (c) `sum(billed_rupees)` and `sum(collected_rupees)` over `dashboard_collections()` equal hand-written sums, and `charged`/`paid` still equal the existing 5b values; (d) review-focus 3: insert a payment on the 2022 fixture charge and a reversal row (negative amount, `reverses_payment_id` set), then `collected_rupees` for 2022 and `outstanding_rupees` are unchanged from before the pair; (e) review-focus 4: end the fixture membership (`ended_on = current_date`) and `outstanding_doors` drops by one and the rupee figures exclude that charge (restore afterwards if later tests depend on it); (f) a pending listing and an expired unredeemed invite each raise `needs_you` by one; (g) review-focus 1: inside a transaction that deletes payments (or against an empty-payments fixture), `days_stale is null`. In the auditor and resident blocks assert `(select count(*) from dashboard_headline()) = 0`. In `rls-smoke.sql` add `dashboard_headline()` to the c1-gets-nothing assert and a `not has_function_privilege('anon', 'dashboard_headline()'::regprocedure, 'execute')` assert.
- [ ] **Step 2: Run and confirm failure.** Run: `bash scripts/db-test.sh`. Expected: FAIL because `dashboard_headline()` does not exist.
- [ ] **Step 3: Write the migration.** Create `dashboard_headline()` as above. For `dashboard_collections()`, `drop function` then recreate with the two new columns (return type changes, so `create or replace` is not allowed), then repeat the revoke/grant for both functions.
- [ ] **Step 4: Run and confirm pass.** Run: `bash scripts/db-test.sh`. Expected: all rls-smoke and rls-admin assertions pass, including the new ones.
- [ ] **Step 5: Apply to the live project and align the filename.** Apply the migration with `mcp__supabase__apply_migration` (`project_id` `kdkdwvyqowxfpwpqpwxi`, name `dashboard_headline`), then `mcp__supabase__list_migrations` to read the recorded version and rename the file to `<recorded_version>_dashboard_headline.sql`. Then spot-check with `execute_sql`: `select * from dashboard_headline()` returns zero rows as the service role (no admin JWT), and `select count(*) from fee_charges` is unchanged at 1134. Stop and tell Vinay if the apply fails; do not retry blindly.

### Task 2: Web library — types, staleness rule, tile view-models

**Files:**
- Modify: `web/src/lib/dashboard.ts`
- Test: `web/src/lib/dashboard.test.ts`

**Interfaces:**
- Consumes: `fyLabel`, `formatDate` from `./fees.ts`; `percent`, `OVERDUE_FROM` from the same file.
- Produces (all exported from `dashboard.ts`):
  - `type Headline` mirroring the Task 1 columns one-to-one (same snake_case names).
  - `YearCollection` gains `billed_rupees: number` and `collected_rupees: number`.
  - `const STALE_AFTER_DAYS = 30`
  - `isStale(daysStale: number | null): boolean` (null is stale)
  - `formatRupees(n: number): string` returning `Rs 4,68,000` (Indian grouping, `Rs 0` for 0, a leading minus for negatives, non-finite becomes `Rs 0`)
  - `type TileTone = 'good' | 'warn' | 'bad' | 'neutral'`
  - `type HeadlineTile = { key: string; label: string; value: string; caption: string; tone: TileTone }`
  - `headlineTiles(h: Headline): HeadlineTile[]` returning exactly six tiles in the spec's order, keys `collected`, `outstanding`, `members`, `signedin`, `heads`, `needs`.

Tile rules: `collected` is tone `warn`, value `Not entered since <formatDate(last_payment_on)>`, caption `Payments recorded up to <date>` when `isStale`; value `No payments entered` when `last_payment_on` is null; value `No charges yet` when not stale and `fy_billed = 0`; otherwise value `<percent>%`, caption `<formatRupees(fy_collected)> of <formatRupees(fy_billed)> billed for <fyLabel(fy_year)>`, tone `good`. `outstanding` value `formatRupees(outstanding_rupees)`, caption `<n> doors, <fyLabel(OVERDUE_FROM)> to <fyLabel(fy_year - 1)>`, tone `bad` when above 0 else `good`. `members` value `<doors_with_member> / <doors_nonvacant>`, caption `<percent>% of non-vacant doors have a member on file`. `signedin` value `<people_signed_in> / <people_total>`, caption `<signups_7d> new sign-ups this week`. `heads` value `<doors_with_head> / <doors_nonvacant>`, caption `doors with a confirmed head of family`. `needs` value is the count, caption `<pending_listings> listings, <pending_claims> claims, <stale_invites> expired invites`, tone `warn` when above 0 else `good`.

- [ ] **Step 1: Write the failing tests** in `dashboard.test.ts`: `formatRupees(468000) === 'Rs 4,68,000'`, `formatRupees(0) === 'Rs 0'`, `formatRupees(999) === 'Rs 999'`, `formatRupees(-1500) === 'Rs -1,500'`, `formatRupees(NaN) === 'Rs 0'`; `isStale(null) === true`, `isStale(30) === false`, `isStale(31) === true`; `headlineTiles` on a fixture headline with `days_stale: 380, last_payment_on: '2025-11-30'` gives a `collected` tile with tone `warn` and value containing `30 Nov 2025`; with `days_stale: 3` and `fy_billed: 199000, fy_collected: 99500` gives value `50%` and tone `good`; with `last_payment_on: null` value `No payments entered`; with `fy_billed: 0` and `days_stale: 3` value `No charges yet` (no NaN anywhere in any tile for that fixture); `outstanding` caption for `fy_year: 2026` contains `2021-22 to 2025-26`; the tile array has six items with the six keys in order.
- [ ] **Step 2: Run and confirm failure.** Run: `cd web && npm test`. Expected: FAIL (missing exports).
- [ ] **Step 3: Implement** the types and functions in `dashboard.ts`. `formatRupees` can use `Intl.NumberFormat('en-IN')` after `Math.trunc`/guarding non-finite.
- [ ] **Step 4: Run and confirm pass.** Run: `cd web && npm test`. Expected: all tests pass, including the existing ones.

### Task 3: Overview tab — headline tiles, drop the door-status donut

**Files:**
- Modify: `web/src/lib/useDashboard.ts` (call `supabase.rpc('dashboard_headline')` in the existing `Promise.all`, include its error in `failed`, expose `headline: Headline | null`, empty array becomes null)
- Modify: `web/src/pages/Dashboard.tsx`
- Modify: `web/src/pages/dashboard.css`

**Interfaces:**
- Consumes: `Headline`, `headlineTiles`, `HeadlineTile`, `TileTone` from Task 2.
- Produces: `useDashboard()` returns `headline: Headline | null` alongside the existing fields.

- [ ] **Step 1: Wire the data.** Add `headline` to `State`, `INITIAL` (null) and the load path as above. Access still keys off the existing "empty overview means no access" check.
- [ ] **Step 2: Render the tiles.** Replace the current four count-up tiles in `OverviewTab` with the six `headlineTiles(headline)` tiles (label, large value, caption; a tone class per tile; each tone also carries a text cue, e.g. the stale tile says "Not entered since", so colour is never the only signal). Pick icons from the existing `IconName` values in `components/iconData.ts` (do not add new icons). Keep the membership donut; remove the door-status donut and its now-unused imports. Add `.tile.tone-warn/-good/-bad` styles using `--warn`, `--good`, `--bad`.
- [ ] **Step 3: Stale line.** The existing "Payments recorded up to <date>" paragraph gets a `warn` class when `isStale(headline.days_stale)`.
- [ ] **Step 4: Verify.** Run: `cd web && npm run lint && npm run build && npm test`. Expected: all clean and passing. Then run `cd web && npm run dev`, open `/dashboard` as an admin, and confirm six tiles render, the Collected tile shows the amber "Not entered since 30 Nov 2025" state, and there is no door-status donut. If no admin session is available in the preview, say so explicitly instead of claiming the page was checked.

### Task 4: Collections tab — rupee bars

**Files:**
- Modify: `web/src/pages/CollectionsTab.tsx`
- Modify: `web/src/pages/dashboard.css` only if the new text needs layout

**Interfaces:**
- Consumes: `YearCollection.billed_rupees`/`collected_rupees`, `formatRupees`, `percent`, `isStale` (needs `daysStale: number | null` passed down as a new prop alongside `recordedUntil`; thread it from `Dashboard.tsx` using `headline?.days_stale ?? null`).

- [ ] **Step 1: Switch the bars to rupees.** Bar widths use `percent(collected_rupees, billed_rupees)`; the text reads `<formatRupees(collected_rupees)> of <formatRupees(billed_rupees)> (<pct>%) · <paid> of <charged> paid` so the old counts stay visible. Zero billed renders an empty bar and no NaN.
- [ ] **Step 2: Stale labelling.** While `isStale(daysStale)`, the current-FY row (year equal to the latest year in `collections`) is labelled "billed, entry pending" instead of showing a low percentage; the existing `laterNote` copy stays.
- [ ] **Step 3: Verify.** Run: `cd web && npm run lint && npm run build && npm test`. Expected: clean. Check the Collections tab the same way as Task 3 step 4.

### Task 5: Final verification (no deploy)

- [ ] **Step 1: Full local run.** `bash scripts/db-test.sh`, then `cd web && npm run lint && npm run build && npm test`, then `node --test scripts/*.test.mjs`. Expected: all pass.
- [ ] **Step 2: Report.** List what changed and what was checked (including whether the UI was seen with a real admin session), remind Vinay that deploy is blocked until payments are entered, and ask whether to commit and open a PR.

## Self-review notes

- Spec coverage: headline function (Task 1), rupee columns (Task 1, 4), staleness (Tasks 2, 3, 4), needs-you (Tasks 1, 2), donut removal (Task 3), tests in `rls-smoke.sql`, `rls-admin.sql` and `dashboard.test.ts` (Tasks 1, 2), deploy note (Global Constraints, Task 5).
- Names checked across tasks: `Headline`, `headlineTiles`, `HeadlineTile`, `isStale`, `formatRupees`, `STALE_AFTER_DAYS`, `billed_rupees`, `collected_rupees`, `days_stale`.
