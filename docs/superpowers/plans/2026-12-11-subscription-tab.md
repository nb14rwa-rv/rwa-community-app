# RWA Subscription Tab Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an "RWA subscription" tab to the household detail page (visible only to that household and the committee) showing per-member paid/unpaid years 2021-22 to 2026-27, the amount due, and a UPI QR per unpaid line, and import the manual-receipt register as historical payments.

**Architecture:** One migration adds charge/payment columns and three SECURITY DEFINER read functions (`can_view_house_fees`, `household_fees`, `fees_recorded_until`) that return nothing to anyone outside the household or committee. The web app calls them from a new hook, renders a tab bar only when access is granted, and builds the UPI link and QR in the browser. A python+node pipeline turns the register workbook into a gitignored SQL import, matched to live memberships.

**Tech Stack:** Postgres/Supabase (SQL, RLS), React 19 + Vite + TypeScript, node:test, `qrcode` (MIT) for the QR, python+openpyxl for the workbook export.

**Spec:** `docs/superpowers/specs/2026-12-11-subscription-tab-design.md`

## Global Constraints

- Free tiers only, MIT, no paid service. One small MIT QR library (`qrcode`) is the only new runtime dependency.
- Never commit resident data, CSV/XLSX, `seed-data/`, `.env*`, the register workbook, or the import SQL. Real UPI id is never written to a committed file; `.env.example` holds empty placeholders only.
- No table privilege is ever granted to `anon`. New functions: `revoke execute ... from public, anon`, then `grant execute ... to authenticated`. This feature adds no new table.
- Rates: Rs 500 for every year up to 2025-26, Rs 1000 for 2026-27 (already in `fee_rates`; amounts come from it, never hard-coded). Financial year label start year is the integer `year` (2021-22 is 2021, 2026-27 is 2026).
- Only the subscription is charged by this change. LM maps to payer `O`, AM (tenant) to payer `T`. The one-time membership fee is not generated.
- Payment note format: `RWA-<door>-<O|T>-<year>`, e.g. `RWA-91A-O-2026`.
- Fee data lives in component state only. It is never stored, and the service worker never caches RPC responses (`workbox.runtimeCaching` stays `[]`).
- Other households and the directory never see unpaid status, amounts, or the tab.
- Supabase calls pass `project_id: kdkdwvyqowxfpwpqpwxi` explicitly. Migration files are named with the version Supabase records when applied.
- Web tests: `cd web && npm test`. DB tests: `bash scripts/db-test.sh`. Script tests: `node --test scripts/*.test.mjs`.

## Review Focus

1. A door like `5/1` or `13-5C` in the payment note: must produce a clean note with no `/` (test in Task 2).
2. A resident of door A asking for door B's fees, or a signed-in non-resident: zero rows and `can_view_house_fees` false (assert in Task 1).
3. A malformed receipt cell (`434/2802224`, `(134/271219)`, `Paid` in a charge year): reported, never guessed or crashing (Task 5).
4. Re-running the import SQL: no duplicate charges or payments (Task 5 test, Task 6 check).
5. `VITE_UPI_ID` unset: amounts still show, no QR is rendered, a "ask the committee" line appears (Task 4).

## File Structure

- Create `supabase/migrations/20261212000000_subscription_fees.sql` (renamed to the recorded version on apply)
- Modify `supabase/tests/rls-smoke.sql`
- Create `web/src/lib/fees.ts`, `web/src/lib/fees.test.ts`: pure types and helpers
- Create `web/src/lib/useHouseholdFees.ts`: data hook
- Create `web/src/pages/SubscriptionTab.tsx`, `web/src/pages/PayQr.tsx`
- Modify `web/src/pages/HouseholdDetail.tsx`, `web/src/index.css`, `web/.env.example`, `web/src/lib/no-persistence.test.ts`, `web/package.json`
- Create `scripts/export-fees-register.py`, `scripts/fees-lib.mjs`, `scripts/fees-lib.test.mjs`, `scripts/build-fees-import.mjs`, `scripts/fixtures/fees-register.csv`, `scripts/fixtures/fees-memberships.csv`
- Modify `CLAUDE.md` (Commands section: one line for the fees import)

---

### Task 1: Migration and database read functions

**Files:**
- Create: `supabase/migrations/20261212000000_subscription_fees.sql`
- Modify: `supabase/tests/rls-smoke.sql` (the "fees" section near the end, before the outsider `e1` lines)

**Interfaces:**
- Produces (SQL):
  - `payment_method` gains value `'legacy_receipt'`.
  - `fee_charges.payer_kind text check (payer_kind in ('O','T'))` (nullable); `payments.receipt_no text`, `payments.receipt_date date` (nullable).
  - `can_view_house_fees(p_house_no text) returns boolean`: `is_admin() or p_house_no in (select my_house_nos())`.
  - `household_fees(p_house_no text) returns table (person_id uuid, full_name text, fee_type fee_type, year int, amount int, paid_amount int, paid boolean, payer_kind text, house_no text)`: rows only if `can_view_house_fees(p_house_no)`, one per charge of people in that door, `paid_amount` = sum of linked payments, `paid` = `paid_amount >= amount`, ordered by `full_name, year desc`.
  - `fees_recorded_until() returns date`: `max(paid_on)` of payments, null unless `is_admin() or is_verified_resident()`.
  - All three: `security definer`, `set search_path = public`, revoked from `public, anon`, granted to `authenticated`.

- [ ] **Step 1: Write the failing assertions** in `rls-smoke.sql`, using `do $$ begin assert ... , 'message'; end $$;` blocks (a failed assert aborts the run via `ON_ERROR_STOP`). Reuse the existing fixtures: resident `c1` (door 91A, approved), outsider `e1`, admin `...0a`, charges for 'Seed Owner' (paid 1000 of 1000) and 'C Two' (unpaid) at door 91A year 2026. Cases:
  - as `c1`: `can_view_house_fees('91A')` is true and `can_view_house_fees('92')` is false; `household_fees('91A')` has 2 rows, the Seed Owner row has `paid = true` and `paid_amount = 1000`, the C Two row has `paid = false`; `household_fees('92')` has 0 rows.
  - as `e1`: `can_view_house_fees('91A')` is false and `household_fees('91A')` has 0 rows; `fees_recorded_until()` is null.
  - as admin: `can_view_house_fees('92')` is true.
  - as `c1`: `fees_recorded_until()` equals `current_date`.
  - `has_function_privilege('anon', 'household_fees(text)', 'execute')` is false, same for the other two functions.
- [ ] **Step 2: Run `bash scripts/db-test.sh`.** Expected: FAIL, function `can_view_house_fees` does not exist.
- [ ] **Step 3: Write the migration** with the interfaces above. Add the enum value with `alter type payment_method add value if not exists 'legacy_receipt';` as its own statement (not used elsewhere in the file). Qualify every column in the SQL function bodies (return column names clash with table columns).
- [ ] **Step 4: Run `bash scripts/db-test.sh`.** Expected: PASS for both `rls-smoke.sql` and `rls-admin.sql`.
- [ ] **Step 5: Commit** `supabase/migrations/20261212000000_subscription_fees.sql supabase/tests/rls-smoke.sql` with message `Add fee read functions and receipt columns`. (Applying to the live database is Task 6, not here.)

---

### Task 2: Pure fee helpers (types, note, UPI link, totals)

**Files:**
- Create: `web/src/lib/fees.ts`
- Test: `web/src/lib/fees.test.ts`

**Interfaces:**
- Produces (all exported from `fees.ts`):
  - `type FeeRow = { person_id: string; full_name: string; fee_type: 'membership' | 'subscription'; year: number; amount: number; paid_amount: number; paid: boolean; payer_kind: 'O' | 'T' | null; house_no: string }`
  - `fyLabel(year: number): string`
  - `paymentNote(door: string, kind: 'O' | 'T', year: number): string`: trims the door, replaces every run of characters outside `[A-Za-z0-9-]` with `-`.
  - `upiUri(p: { vpa: string; payee: string; amount: number; note: string }): string`: `pa` is left unencoded, `pn` and `tn` use `encodeURIComponent`, `am` has two decimals, `cu=INR`.
  - `dueAmount(r: FeeRow): number` (never negative), `outstandingTotal(rows: FeeRow[]): number`
  - `groupByPerson(rows: FeeRow[]): { person_id: string; full_name: string; payer_kind: 'O' | 'T'; years: FeeRow[] }[]`: people sorted by name, `years` descending, `payer_kind` of null treated as `'O'`.

- [ ] **Step 1: Write failing tests** in `fees.test.ts` (node:test, import with `.ts` extension like `memberFormat.test.ts`):
  - `fyLabel(2021) === '2021-22'`, `fyLabel(2026) === '2026-27'`, `fyLabel(2099) === '2099-00'`.
  - `paymentNote('91A','O',2026) === 'RWA-91A-O-2026'`; `paymentNote('5/1','T',2025) === 'RWA-5-1-T-2025'`; `paymentNote(' 13-5C ','O',2026) === 'RWA-13-5C-O-2026'`; no result ever contains `/` or a space.
  - `upiUri({ vpa: 'rwa@bank', payee: 'Test Assoc', amount: 1000, note: 'RWA-91A-O-2026' }) === 'upi://pay?pa=rwa@bank&pn=Test%20Assoc&am=1000.00&cu=INR&tn=RWA-91A-O-2026'`.
  - `dueAmount` returns 0 for a row with `paid_amount > amount`; `outstandingTotal` sums only unpaid rows' due amounts (one paid 500, one unpaid 500, one partly paid 200 of 500 gives 800).
  - `groupByPerson` orders names alphabetically, years 2026 then 2021, and a null `payer_kind` becomes `'O'`.
- [ ] **Step 2: Run `cd web && npm test`.** Expected: FAIL, cannot find `fees.ts`.
- [ ] **Step 3: Implement `fees.ts`** to the signatures above (no storage APIs; see Task 4's no-persistence list).
- [ ] **Step 4: Run `cd web && npm test`.** Expected: all pass.
- [ ] **Step 5: Commit** `web/src/lib/fees.ts web/src/lib/fees.test.ts` with message `Add fee helpers and UPI link builder`.

---

### Task 3: Data hook

**Files:**
- Create: `web/src/lib/useHouseholdFees.ts`

**Interfaces:**
- Consumes: `FeeRow` from Task 2, RPCs from Task 1, `supabase` from `./supabase`.
- Produces: `useHouseholdFees(houseNo: string): { access: 'checking' | 'yes' | 'no'; rows: FeeRow[]; recordedUntil: string | null; status: 'loading' | 'ready' | 'error'; error: string | null; retry: () => void }`.
  Behaviour: first calls `can_view_house_fees`; on `false` (or an RPC error on that call) sets `access: 'no'` and calls nothing else; on `true` sets `access: 'yes'` and loads `household_fees` and `fees_recorded_until` together. Mount keyed by door like `useHouseholdDetail`; cancelled flag on unmount; state only, no storage. (The tab bar must not wait on `household_fees`: `access` resolves from the first call.)

- [ ] **Step 1: Implement** the hook following the structure of `web/src/lib/useHouseholdDetail.ts` (same cancelled flag, retry counter, error text fallback `'Could not load the details.'`).
- [ ] **Step 2: Run `cd web && npm run build && npm run lint`.** Expected: no type or lint errors.
- [ ] **Step 3: Commit** `web/src/lib/useHouseholdFees.ts` with message `Add household fees hook`.

---

### Task 4: Tabs, subscription tab and QR

**Files:**
- Create: `web/src/pages/SubscriptionTab.tsx`, `web/src/pages/PayQr.tsx`
- Modify: `web/src/pages/HouseholdDetail.tsx`, `web/src/index.css`, `web/.env.example`, `web/src/lib/no-persistence.test.ts`, `web/package.json` (via npm)

**Interfaces:**
- Consumes: `useHouseholdFees` (its return type, exported as `HouseholdFees`; add `export type HouseholdFees = ReturnType<typeof useHouseholdFees>` to the hook file in this task), `groupByPerson`, `outstandingTotal`, `dueAmount`, `fyLabel`, `paymentNote`, `upiUri`.
- Produces: `SubscriptionTab({ fees }: { fees: HouseholdFees })` default export (it does no fetching itself); `PayQr({ uri, note, amount }: { uri: string; note: string; amount: number })` default export (renders the QR image via `QRCode.toDataURL(uri, { margin: 2, width: 240 })`, an `<img alt>` describing the amount and note, the note as text, and an "Open in UPI app" link to `uri`).

- [ ] **Step 1: Install** `cd web && npm install qrcode && npm install -D @types/qrcode`. Confirm both are MIT in `package.json` metadata (`npm view qrcode license`).
- [ ] **Step 2: Add the new files to the banned-word list test.** In `no-persistence.test.ts` append `src/pages/SubscriptionTab.tsx`, `src/pages/PayQr.tsx`, `src/lib/useHouseholdFees.ts`, `src/lib/fees.ts` to `files`. Run `cd web && npm test`. Expected: FAIL (files missing) until Step 3 creates them.
- [ ] **Step 3: Implement `SubscriptionTab`.**
  - Reads `VITE_UPI_ID` and `VITE_UPI_PAYEE` from `import.meta.env`.
  - Uses `fees.status`, `fees.rows`, `fees.recordedUntil`, `fees.retry`. Loading and error states mirror `HouseholdDetail` (skeleton, `role="alert"`, Retry, offline message).
  - Empty state when `rows.length === 0`: "No subscription charges for this house."
  - Top line: "Outstanding: Rs <total>" and "Payments recorded up to <recordedUntil formatted as D MMM YYYY>" (omit the second line when null).
  - One `.fee-card` per person from `groupByPerson`, showing name and `Owner`/`Tenant`, then a row per year: `fyLabel`, "Paid", or "Unpaid, Rs <due>" plus a "Pay" button.
  - "Pay" toggles an inline `PayQr` for that row only (one open at a time), built from `upiUri({ vpa, payee, amount: dueAmount(row), note: paymentNote(row.house_no, payerKind, row.year) })`.
  - When `VITE_UPI_ID` is empty or unset, show no Pay buttons and one line: "Online payment isn't set up yet. Ask the committee."
- [ ] **Step 4: Modify `HouseholdDetail.tsx`.**
  - Call `useHouseholdFees(houseNo)` in `Detail`. When `access === 'yes'`, render a `role="tablist"` bar with two `role="tab"` buttons "Family" and "RWA subscription"; the active tab comes from the `tab` search param (`tab=subscription` selects the fees tab, anything else selects Family) and tab clicks use `setSearchParams` with `replace: true`.
  - For `access` of `checking` or `no`, render exactly what renders today, with no tab bar.
  - Extract the existing members list JSX into a local `Family` component with no behaviour change.
  - Render `<SubscriptionTab fees={fees} />` only on the subscription tab (one fetch, owned by `Detail`).
- [ ] **Step 5: Styles and env.** Add `.tabs`, `.tab`, `.tab[aria-selected="true"]`, `.fee-card`, `.fee-row`, `.pay-qr` to `index.css` in the existing style (mobile first, `var(--accent)`, safe-area untouched). Add `VITE_UPI_ID=` and `VITE_UPI_PAYEE=` (empty) with a comment to `web/.env.example`.
- [ ] **Step 6: Run `cd web && npm test && npm run build && npm run lint`.** Expected: all pass (the no-persistence test now passes).
- [ ] **Step 7: Smoke check.** `cd web && npm run dev -- --bypass-lock` and open `/door?no=2` while signed in. Until Task 6 applies the migration the access call errors, so no tab bar should show and the Family list must look exactly as before. Record what you saw (the real tab check happens in Task 6).
- [ ] **Step 8: Commit** `web/` changes (`web/package.json web/package-lock.json web/src web/.env.example`) with message `Add RWA subscription tab with UPI QR`.

---

### Task 5: Register import pipeline

**Files:**
- Create: `scripts/export-fees-register.py`, `scripts/fees-lib.mjs`, `scripts/fees-lib.test.mjs`, `scripts/build-fees-import.mjs`
- Create: `scripts/fixtures/fees-register.csv`, `scripts/fixtures/fees-memberships.csv` (synthetic only; both are allowed by the `.gitignore` exception once added under `scripts/fixtures/`)
- Modify: `CLAUDE.md` (Commands: one line)

**Interfaces:**
- `export-fees-register.py <register.xlsx> <outDir>`: reads `Sheet1` (header row contains `House No`), writes `<outDir>/fees-register.csv` with columns `house_no,name,m_type,status,y2017,...,y2026` (raw cell text, trimmed). Reuse `_xlsx_util.cell_text/find_header/write_csv`. Rows without a house number are dropped.
- `fees-lib.mjs` exports:
  - `YEARS: number[]` = 2017..2026, `CHARGE_YEARS: number[]` = 2021..2026.
  - `parseCell(raw: string | null | undefined): { kind: 'blank' } | { kind: 'unpaid' } | { kind: 'paid_no_receipt' } | { kind: 'receipt'; no: string; date: string } | { kind: 'unknown'; raw: string }`. `unpaid` is `NP` or `Pending` (case-insensitive). `paid_no_receipt` is `Paid`. `receipt` accepts `n/ddmmyy`, the same wrapped in parentheses, and `n/d-m-yyyy`-style separators `.`, `-`, `/`; `date` is ISO `YYYY-MM-DD`, two-digit years are 20yy, and an impossible calendar date is `unknown`.
  - `chargePlan(row: { m_type: string; status: string; cells: Record<number, string> }): { payerKind: 'O' | 'T'; years: number[] } | null`: null unless `m_type` is `LM` or `AM` and `status` is not `V`; `payerKind` is `O` for LM and `T` for AM; start year is the earliest year in `YEARS` whose cell is not `blank`; no non-blank cell gives null; `years` are the `CHARGE_YEARS` that are `>= start`.
  - `matchMembership(houseNo: string, name: string, memberships: { house_no: string; person_id: string; full_name: string }[]): { status: 'matched'; person_id: string } | { status: 'none' } | { status: 'ambiguous' }`: candidates are rows with the same `house_no` and `sameName(name, full_name)` from `scripts/name-match.mjs`; exactly one is matched.
  - `buildImportSql(items: { person_id: string; house_no: string; payerKind: 'O' | 'T'; year: number; receipt: { no: string; date: string } | null }[]): string`: one `begin; ... commit;` script. Per item it inserts a charge with `amount = (select amount from fee_rates where fee_type = 'subscription' and year = <year>)` and `on conflict (person_id, fee_type, year) do nothing`; for a receipt it inserts a payment (`method 'legacy_receipt'`, `amount` = the charge's amount, `receipt_no`, `receipt_date`, `paid_on` = receipt date, `reference` null) selecting from that charge and guarded by `not exists (select 1 from payments where charge_id = fc.id and method = 'legacy_receipt')`. Values are quoted with `q` from `csv-util.mjs`.
- `build-fees-import.mjs <fees-register.csv> <memberships.csv> [outDir=seed-data]`: `memberships.csv` columns `house_no,person_id,full_name` (exported from the live database, local only). Writes `<outDir>/fees-import.sql`, `<outDir>/fees-unmatched.csv` (register rows that were `none`/`ambiguous`, plus each `unknown` cell with house, year and raw text), and `<outDir>/fees-import-report.txt` containing counts only (rows read, planned charges per year, receipts, unpaid, unknown cells, unmatched, ambiguous).

- [ ] **Step 1: Write failing tests** in `scripts/fees-lib.test.mjs` (node:test; fixtures under `scripts/fixtures/`, all names invented):
  - `parseCell`: `'173/240121'` gives receipt no `'173'` date `'2021-01-24'`; `'(134/271219)'` gives `'134'`, `'2019-12-27'`; `'NP'`, `' pending '` give `unpaid`; `'Paid'` gives `paid_no_receipt`; `''`, `null`, `'  '` give `blank`; `'434/2802224'` and `'12/300225'` (30 Feb 2025, an impossible date) give `unknown` with the raw text.
  - `chargePlan`: LM with `y2017='Paid'` and blanks after gets all six charge years and `O`; AM with first entry in 2024 gets `[2024,2025,2026]` and `T`; LM with no entries gets `null`; `status 'V'` gets `null`; empty `m_type` gets `null`.
  - `matchMembership`: same name different door gives `none`; two same-name members in one door give `ambiguous`; `'Dayananda K M'` matches `'Dayananda K.M'`.
  - `buildImportSql`: output starts with `begin;` and ends with `commit;`; for a receipt item it contains `'legacy_receipt'`, the `not exists` guard and `on conflict (person_id, fee_type, year) do nothing`; an item with `receipt: null` contains no `insert into payments`; a name or receipt text containing `'` is escaped.
  - Idempotency check as an SQL-text assertion: running `buildImportSql` twice on the same items gives identical text (the guards, not the script, make a re-run safe; Task 6 verifies the live re-run).
- [ ] **Step 2: Run `node --test scripts/*.test.mjs`.** Expected: FAIL, `fees-lib.mjs` not found.
- [ ] **Step 3: Implement `fees-lib.mjs`** to the interfaces above.
- [ ] **Step 4: Run `node --test scripts/*.test.mjs`.** Expected: PASS.
- [ ] **Step 5: Implement `export-fees-register.py` and `build-fees-import.mjs`** against the fixtures. Run the builder on `scripts/fixtures/fees-register.csv` and `scripts/fixtures/fees-memberships.csv` into a temp directory. Expected: `fees-import-report.txt` counts match the fixture by hand (state the expected counts in the fixture's header comment or in the test), one unmatched row and one unknown cell reported.
- [ ] **Step 6: Add one Commands line to `CLAUDE.md`:** `python scripts/export-fees-register.py <site_wise_list.xlsx> seed-data`, then `node scripts/build-fees-import.mjs seed-data/fees-register.csv seed-data/memberships.csv` (writes a gitignored SQL import and a counts-only report).
- [ ] **Step 7: Commit** `scripts/export-fees-register.py scripts/fees-lib.mjs scripts/fees-lib.test.mjs scripts/build-fees-import.mjs scripts/fixtures/fees-register.csv scripts/fixtures/fees-memberships.csv CLAUDE.md` with message `Add fee register import pipeline`.

---

### Task 6: Apply to the live project and verify (needs Vinay's go-ahead at each gate)

**Files:** none committed except the renamed migration file.

Stop and ask Vinay before step 1, and again before step 5. These steps write to the live database `kdkdwvyqowxfpwpqpwxi`.

- [ ] **Step 1 (gate: Vinay says go): Apply the migration** with the Supabase MCP `apply_migration`, `project_id: kdkdwvyqowxfpwpqpwxi`, name `subscription_fees`, the file contents as the query. Then `list_migrations` and rename `supabase/migrations/20261212000000_subscription_fees.sql` to the recorded version. Commit the rename with message `Record applied migration version for subscription fees`.
- [ ] **Step 2: Export live memberships** (local, gitignored) with `execute_sql`: `select p.house_no, p.id as person_id, p.full_name from rwa_memberships m join people p on p.id = m.person_id where m.ended_on is null`. Save as `seed-data/memberships.csv`. Print only the row count.
- [ ] **Step 3: Build the import.** `python scripts/export-fees-register.py "C:\Users\vinay\Downloads\1. Site wise list 30112025.xlsx" seed-data`, then `node scripts/build-fees-import.mjs seed-data/fees-register.csv seed-data/memberships.csv`. Show Vinay the report counts only (never names, receipts or amounts per person).
- [ ] **Step 4: Review with Vinay.** Walk through the unmatched/ambiguous/unknown counts. Fix by editing the local CSVs or leaving them, as Vinay decides. Rebuild if anything changed.
- [ ] **Step 5 (gate: Vinay approves the counts): Run `seed-data/fees-import.sql`** against the live project (`execute_sql` in chunks if it is too large for one call, each chunk its own `begin/commit`-safe unit). Then verify with SQL, printing counts only: charges per year; payments with method `legacy_receipt`; paid vs unpaid per year; zero rows with `payer_kind` null. Run the same import a second time and confirm all counts are unchanged.
- [ ] **Step 6: Check the app.** Start the dev server; Vinay signs in as admin and opens a door with charges, then a door of another household as a non-member if one is available. Confirm: tab bar visible for admin, unpaid rows show Pay, "Payments recorded up to" shows a Nov 2025 date, the Family tab is unchanged.
- [ ] **Step 7: Set the payee** in `web/.env.local` (`VITE_UPI_ID`, `VITE_UPI_PAYEE`; Vinay supplies the values from the QR photo) and in the Cloudflare Pages environment settings for `nb14-rwa`. Do not commit them.
- [ ] **Step 8: The Rs 1 test.** Vinay makes a real Rs 1 payment from two different UPI apps using a generated link (build it in the browser console by calling `upiUri` with `amount: 1`; no code change), and confirms the amount and note `RWA-<door>-<O|T>-<year>` appear in the bank statement. If a link is refused or the note is dropped, record that in the spec and switch the tab to the fallback (show the plain UPI id and the exact note to type) before telling any resident.
- [ ] **Step 9:** Report to Vinay: what is live, counts, anything skipped, and that nothing has been pushed.
