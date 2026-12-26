# Event budgets, donor insights and Donations dashboard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Admins can plan an event budget with variables and a target, and the Dashboard's Donations section shows per-event collected/spent/budget cards plus donor insights, all admin-only.

**Architecture:** Two new admin-only tables written only through `SECURITY DEFINER` functions (audit-logged, frozen when funds close); five admin-only read functions; pure TypeScript helpers for the arithmetic and bands (unit tested); React cards that replace `DonationsCard` and a budget editor inside the existing event funds section.

**Tech Stack:** Supabase Postgres (plpgsql, RLS), React + Vite + TypeScript, `node:test` for `web/src/lib/*.test.ts`, `supabase/tests/*.sql` run by `bash scripts/db-test.sh`.

**Spec:** `docs/superpowers/specs/2026-12-21-event-budgets-and-donor-insights-design.md`

## Global Constraints
- Supabase project `kdkdwvyqowxfpwpqpwxi` only; pass it explicitly. Migrations in `supabase/migrations/` named with the version Supabase records when applied. Do NOT apply to the live project until Vinay says so (Task 7).
- Every new table: RLS on, explicit `grant select ... to authenticated`, nothing to `anon`, a line in `supabase/tests/rls-smoke.sql`; no insert/update/delete grant (writes only via functions).
- Every new function: `revoke execute ... from public, anon, authenticated` then `grant execute ... to authenticated`; body guarded by `is_admin()`; never granted to `anon`.
- Money is whole rupees (`int`); quantities `numeric`. Budget categories are exactly: stage, food, sound_light, printing, decor, performers, transport, supplies, other.
- Residents never see budgets, targets, variance or donors; `event_funds_summary()` stays unchanged.
- Max two cards per row; short labels; theme tokens from `theme.css`; planned = `#1f6fb5`, actual = `#1ba596` (validated pair), over budget = `var(--bad)`, near budget (>= 90%) = `var(--warn)`. No border radius above 12px.
- Never commit resident data or `.env*`. Commit message trailer lines per the session's attribution reminder.

## Review Focus
- Budget line linked to a variable with value 0 or a deleted variable: planned amount is 0, deletion of a used variable is refused.
- Event with a budget but no spending (and the reverse): no NaN, no divide by zero, bars show 0% and "No spend yet".
- Funds closed event: every budget write function raises; reads still work.
- Reversed donations (negative rows) must not count as donors or inflate gift bands or "repeat" counts.
- Typed-name donors differing by case or spaces ("Ravi  Kumar" vs "ravi kumar") are one "possible match"; two different people on the roll with the same name stay separate.

---

### Task 1: Budget arithmetic and bands (pure TypeScript)

**Files:**
- Create: `web/src/lib/budget.ts`
- Test: `web/src/lib/budget.test.ts`

**Interfaces:**
- Produces:
  - `type BudgetLine = { id: string; category: string; label: string; qty: number; qty_variable_id: string | null; unit_cost: number }`
  - `type Variable = { id: string; name: string; value: number }`
  - `plannedAmount(line: BudgetLine, vars: Variable[]): number` (whole rupees, `Math.round(qty * unit_cost)`; effective qty is the linked variable's value, or 0 if the link is dangling)
  - `budgetTotal(lines: BudgetLine[], vars: Variable[]): number`
  - `type Band = 'none' | 'ok' | 'near' | 'over'`; `spendBand(spent: number, budget: number): Band` (`none` when budget <= 0; `near` at >= 90% and <= 100%; `over` above 100%)
  - `pctOf(part: number, whole: number): number` (integer, 0 when whole <= 0, not clamped above 100)
  - `type GiftBand = { label: string; min: number; max: number | null }`; `GIFT_BANDS: GiftBand[]` = under 500, 500-999, 1000-4999, 5000 and over; `giftBand(amount: number): string` returns the label.
  - `categoryCompare(lines, vars, actual: { category: string; total: number }[]): { category: string; planned: number; actual: number }[]` (union of categories, ordered by larger of planned/actual descending).

- [ ] **Step 1: Write failing tests** in `budget.test.ts`: `plannedAmount` for a flat line (qty 1 x 5000 = 5000), a variable-linked line (150 x 120 = 18000), a dangling link (0), rounding (2.5 x 101 = 253, half up); `spendBand` at 0 budget (`none`), 89% (`ok`), 90% (`near`), 100% (`near`), 101% (`over`); `pctOf(5, 0) === 0`; `giftBand(499)`, `giftBand(500)`, `giftBand(5000)`; `categoryCompare` includes an actual-only category and a planned-only category.
- [ ] **Step 2: Run** `cd web && npm test` ; expected: FAIL (module missing).
- [ ] **Step 3: Implement** `web/src/lib/budget.ts` to the signatures above (no dependencies; `.ts` import extensions like the other lib files).
- [ ] **Step 4: Run** `cd web && npm test`; expected: all pass.
- [ ] **Step 5: Commit** `web/src/lib/budget.ts web/src/lib/budget.test.ts` ("add event budget arithmetic and bands").

---

### Task 2: Budget tables and write functions (migration)

**Files:**
- Create: `supabase/migrations/<version>_event_budgets.sql` (use a timestamp after `20261220090210`; rename to the Supabase-recorded version at apply time)
- Modify: `supabase/tests/rls-smoke.sql`, `supabase/tests/rls-admin.sql`

**Interfaces:**
- Produces SQL objects:
  - `events.fund_target int check (fund_target is null or fund_target >= 0)`
  - `event_variables(id, event_id, name, value numeric check >= 0, created_at)`, unique `(event_id, lower(btrim(name)))`, name 1-40 chars after trim
  - `event_budget_lines(id, event_id, category text check in the nine categories, label text 1-80, qty numeric default 1 check >= 0, qty_variable_id uuid references event_variables, unit_cost int check >= 0, note text, created_at)`
  - `save_event_variable(p_event_id uuid, p_id uuid, p_name text, p_value numeric) returns uuid` (null `p_id` inserts)
  - `delete_event_variable(p_id uuid) returns void` (raises when any line uses it)
  - `save_budget_line(p_event_id uuid, p_id uuid, p_category text, p_label text, p_qty numeric, p_qty_variable_id uuid, p_unit_cost int, p_note text) returns uuid`
  - `delete_budget_line(p_id uuid) returns void`
  - `set_fund_target(p_event_id uuid, p_target int) returns void` (null clears)
  - `copy_event_budget(p_from uuid, p_to uuid, p_replace boolean) returns void` (copies variables then lines, remapping variable links; raises if target has a budget and `p_replace` is false; copies `fund_target` only when the target has none)
  - Each write function: `is_admin()` required, raises `'the funds of this event are closed'` when `events.funds_closed_on is not null`, raises on an unknown event, and calls `log_action('budget_...', 'event_budget_lines'|'event_variables'|'events', id::text, detail)`.

- [ ] **Step 1: Write failing DB tests** appended to `rls-smoke.sql` (unlinked user reads 0 rows of both tables, anon has no table privilege, authenticated has no insert/update/delete privilege, anon cannot execute any new function) and `rls-admin.sql` (admin saves a variable and a line; a line linked to a variable; deleting the used variable raises; closed event raises on every write; non-admin call raises; copy remaps variable ids and refuses to overwrite without `p_replace`; audit_log has a row per write).
- [ ] **Step 2: Run** `bash scripts/db-test.sh`; expected: new assertions FAIL (objects missing).
- [ ] **Step 3: Write the migration** to the interfaces above, following `20261219*_event_funds.sql` for the grant/revoke and `log_action` conventions.
- [ ] **Step 4: Run** `bash scripts/db-test.sh`; expected: both RLS tests pass.
- [ ] **Step 5: Commit** the migration and both test files ("add event budget tables and write functions").

---

### Task 3: Admin read functions (migration)

**Files:**
- Create: `supabase/migrations/<version>_budget_and_donor_reads.sql`
- Modify: `supabase/tests/rls-smoke.sql`, `supabase/tests/rls-admin.sql`

**Interfaces:**
- Consumes: Task 2 tables; existing `fund_collected(uuid)`, `fund_spent(uuid)`, `fund_cash_raw(uuid)`, `fund_open_reimbursements(uuid)`.
- Produces (all `security definer`, `stable`, first line guard `is_admin()` so non-admins get zero rows):
  - `event_budget(p_event_id uuid) returns table (line_id uuid, category text, label text, qty numeric, qty_variable_id uuid, unit_cost int, planned int, note text)` plus `event_variables_list(p_event_id uuid) returns table (id uuid, name text, value numeric, used_by int)`; target comes from `event_fund_overview()`.
  - `event_fund_overview() returns table (event_id uuid, title text, starts_on date, closed boolean, target int, budget int, collected int, spent int, balance int, donors int, avg_gift int, cash_share int, open_reimbursements int, open_reimbursement_amount int, cash_in_hand int, last_expense_on date)` one row per event with funds activity or a budget, plus a general-funds row (`event_id` null). `donors` counts distinct net-positive donors; `avg_gift` is net collected / donors; `cash_share` is integer percent.
  - `donor_insights(p_event_id uuid) returns table (donors int, new_donors int, repeat_donors int, lapsed_donors int, from_roll int, outside int, owners int, tenants int, band_label text, band_count int)` where `p_event_id` null means the current financial year (April to March, India date); `new` = no net donation to any other event or earlier date, `lapsed` = gave before and nothing in this scope. Bands match `GIFT_BANDS` in Task 1.
  - `donor_list(p_kind text, p_event_id uuid) returns table (donor_key text, donor_name text, house_no text, possible_match boolean, total int, gifts int, events_given int, last_gift_on date)`; `p_kind` is `top` (highest total in scope, limit 10) or `lapsed`. Donor identity: `person_id` when set, else `lower(btrim(regexp_replace(donor_name, '\s+', ' ', 'g')))` with `possible_match = true`. Net amounts exclude reversed donations and reversal rows.
  - `never_donated_doors() returns table (house_no text)` non-vacant doors with no net-positive donation of any kind linked to the door.

- [ ] **Step 1: Write failing tests** (admin sees expected rows from a small fixture: one roll donor giving to two events, one typed name "Ravi  Kumar" and "ravi kumar", a reversed donation, a closed event; non-admin gets 0 rows from every function; anon cannot execute any). Assertions: reversed donor not counted; the two typed names are one `possible_match` donor; two roll people with the same name stay two rows; lapsed excludes anyone who gave in scope; budget with zero spend returns `spent = 0`, no error.
- [ ] **Step 2: Run** `bash scripts/db-test.sh`; expected: FAIL.
- [ ] **Step 3: Write the migration** (reuse `fund_collected`/`fund_spent`; compute donor net per key with one CTE over `donations`).
- [ ] **Step 4: Run** `bash scripts/db-test.sh`; expected: pass.
- [ ] **Step 5: Commit** ("add admin budget and donor read functions").

---

### Task 4: Budget editor on the event funds section

**Files:**
- Create: `web/src/pages/BudgetEditor.tsx`
- Modify: `web/src/pages/EventFundsSection.tsx` (render `<BudgetEditor eventId closed />` above the ledger, admin only), `web/src/pages/funds.css`

**Interfaces:**
- Consumes: Task 1 (`plannedAmount`, `budgetTotal`, `BudgetLine`, `Variable`), Task 2 write functions, Task 3 `event_budget`, `event_variables_list`, `event_fund_overview`.
- Produces: `BudgetEditor({ eventId, closed }: { eventId: string; closed: boolean })`.

- [ ] **Step 1: Write the component.** Sections in order: Target (number input, Save, clear), Variables (name, value, add/edit/delete; delete shows the server error if used), Lines (category select of the nine, label, quantity as a number or "from variable" select, unit cost, live planned amount, delete), total planned, "Copy from another event" (select of other events, confirm text if a budget exists then `p_replace: true`). When `closed`, show read-only values and no inputs. Server errors shown inline; a failed write never clears the form.
- [ ] **Step 2: Verify** `cd web && npx tsc -b && npx oxlint src/pages/BudgetEditor.tsx` clean; `npm test` passes.
- [ ] **Step 3: Browser check** (needs the migration applied locally or on a dev DB; if only live exists, skip to Task 7 and say so): add a variable "Attendees" = 150, a line food 150 x 120, total shows Rs 18,000; change the variable to 200, total shows Rs 24,000.
- [ ] **Step 4: Commit** ("add event budget editor").

---

### Task 5: Donations dashboard section (event cards and charts)

**Files:**
- Create: `web/src/pages/DonationsSection.tsx`, `web/src/pages/EventFundCards.tsx`
- Modify: `web/src/pages/Dashboard.tsx` (replace `<DonationsCard />` with `<DonationsSection />`), `web/src/pages/dashboard.css`
- Delete: `web/src/pages/DonationsCard.tsx` once unused

**Interfaces:**
- Consumes: Task 1 helpers, Task 3 `event_fund_overview`, `event_budget`.
- Produces: `DonationsSection()` (fetches `event_fund_overview`, renders nothing when there are no rows or on error), `EventFundCards({ row })` for one event.

- [ ] **Step 1: Build `EventFundCards`**: an event picker (chips, latest event selected) then four cards in a two-column grid: Collected vs target (bar via `pctOf`; no bar and "No target" when `target` null), Spent vs budget (bar and `spendBand` colour; "No budget" when none), Balance (collected minus spent; second line "Projected" = collected minus budget when a budget exists), Needs attention (only non-zero items: cash in hand, open reimbursements with amount, over budget; "All clear" otherwise). One big figure and one short note per card, same card style as the headline tiles.
- [ ] **Step 2: Planned vs actual chart**: paired horizontal bars per category from `categoryCompare` (planned blue, actual teal, over-budget actual in `--bad`), with a legend, values at bar ends, and a "Show as table" `<details>` like the demographics card. Events comparison: one row per event with collected and spent bars.
- [ ] **Step 3: Verify** `npx tsc -b`, `npx oxlint`, `npm test`; check the layout at 390px width and 1200px width with the dev server (`http://localhost:5173/`): never more than two cards per row, no horizontal scroll.
- [ ] **Step 4: Commit** ("redesign Donations dashboard section").

---

### Task 6: Donors panel

**Files:**
- Create: `web/src/pages/DonorsPanel.tsx`, `web/src/lib/donors.ts`
- Test: `web/src/lib/donors.test.ts`
- Modify: `web/src/pages/DonationsSection.tsx` (render the panel below the event cards), `web/src/pages/dashboard.css`

**Interfaces:**
- Consumes: Task 3 `donor_insights`, `donor_list`, `never_donated_doors`; Task 1 `GIFT_BANDS`, `pctOf`.
- Produces: `lapsedDonorMessage(): string` in `donors.ts` (generic WhatsApp text, contains no name, door or amount); `DonorsPanel({ eventId }: { eventId: string | null })`.

- [ ] **Step 1: Write failing test** `lapsedDonorMessage` returns text containing a thank-you and "no obligation" style wording, and matches none of `/\d/` (no amounts, doors or counts) and contains no `Rs`.
- [ ] **Step 2: Run** `cd web && npm test`; expected FAIL, then implement `donors.ts`; run again, expected pass.
- [ ] **Step 3: Build the panel**: three count cards (New, Repeat, Lapsed, two per row), gift-size bar chart from `band_label`/`band_count`, "Who gives" split (roll vs outside, owners vs tenants) as one stacked bar, Top 10 bar list, Lapsed list (each row: name, last gift date, "possible match" tag when set), a "Copy message" button using `lapsedDonorMessage()`, and "Never donated: N doors" with an expandable door-number list and the note "Tenants and others may give in other ways." No donor names on the panel for the never-donated list.
- [ ] **Step 4: Verify** `npx tsc -b`, `npx oxlint`, `npm test`, and a browser check as an admin: counts add up (`new + repeat = donors`), a reversed donation does not appear.
- [ ] **Step 5: Commit** ("add donors panel").

---

### Task 7: Docs, full verification, and (on approval) apply the migrations

**Files:**
- Modify: `CLAUDE.md` (Decisions: edit the event-funds line "Actuals only, no target" and the donations line "no donor list" to say they apply to residents and the public; add a line for budgets and donor insights pointing at the spec), `supabase/tests/README.md` if it lists tests

- [ ] **Step 1: Edit CLAUDE.md** as above.
- [ ] **Step 2: Run the full checks:** `cd web && npm run lint && npx tsc -b && npm test && npm run build`, then `bash scripts/db-test.sh`; expected: all pass.
- [ ] **Step 3: STOP and ask Vinay** before applying the two migrations to Supabase project `kdkdwvyqowxfpwpqpwxi`. On approval apply them in filename order with `project_id` set explicitly, rename the files to the recorded versions, and re-run the Task 4 and 5 browser checks against real data.
- [ ] **Step 4: Commit** the docs and renamed migrations ("document event budgets and donor insights").
