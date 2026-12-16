# Donations Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Admins record donations (from residents or outsiders) and reverse mistakes; a household sees its own donations on Home; the dashboard shows this year's donations total, all without touching fees or subscription badges.

**Architecture:** A new append-only `donations` table with three admin-only/own-door functions, modelled on `payments`/`record_payment`/`reverse_payment`. The web adds a donation path to the quick-payment sheet, an Admin "Donations" section, a per-door list on Home and a dashboard card.

**Tech Stack:** Postgres (Supabase migrations, `scripts/db-test.sh`), React + Vite, `node:test` on `web/src/lib/*.test.ts`.

**Spec:** `docs/superpowers/specs/2026-12-17-donations-design.md`

## Global Constraints

- Free tiers only. Resource scope: Supabase `kdkdwvyqowxfpwpqpwxi`, Cloudflare `nb14-rwa`, GitHub `nb14rwa-rv/rwa-community-app`. **Do not apply the migration to the live project in this plan.**
- New table: RLS in the same migration, explicit `grant select ... to authenticated` (no insert/update/delete, never anything to `anon`), and a line in `supabase/tests/rls-smoke.sql`. `rls-admin.sql` fails if a public table lacks the grant.
- Every new function: `revoke execute ... from public, anon;` then `grant execute ... to authenticated;`.
- Donations never touch `fee_charges`, `payments`, `rwa_memberships`, `sub_status` or `last_payment_on`.
- Amounts are whole rupees. Methods are `payment_method` (`upi`, `bank_transfer`, `cash`). A reversal row copies the original `paid_on` (so a year's net total stays in the right financial year) (my call).
- Migration filename: any timestamp sorting after `20261216110414`; rename it to the version Supabase records when it is applied at ship time.
- Web changes keep existing CRLF line endings in edited files.

## Review Focus

1. Donor is a resident whose household owes nothing: the donation is accepted and the sheet does not say "Nothing is due". (Task 3.)
2. Same bank reference or cash receipt number used once as a payment and once as a donation: the second is rejected, in both directions. (Task 1 test.)
3. A reversed donation: net FY total drops, household list shows it tagged, a second reversal is refused. (Task 1 test.)
4. A resident of door A calls `household_donations('B')`: zero rows; admin sees any door. (Task 1 test.)
5. Outsider donor (no door) with a blank or whitespace-only name, or both a person and a name given: rejected. (Tasks 1 and 2 tests.)

---

### Task 1: Database (table, functions, tests)

**Files:**
- Create: `supabase/migrations/20261217120000_donations.sql`
- Modify: `supabase/tests/rls-smoke.sql`, `supabase/tests/rls-admin.sql` (append a section `== donations` before the final `\echo ALL ADMIN-PATH CHECKS PASSED`)

**Interfaces:**
- Produces (SQL):
  - table `donations(id uuid pk default gen_random_uuid(), batch_id uuid not null, person_id uuid references people, house_no text, donor_name text not null check (btrim(donor_name) <> ''), amount int not null, method payment_method not null, reference text, receipt_no text, received_by_name text, paid_on date not null, purpose text check (char_length(purpose) <= 120), note text, recorded_by uuid references auth.users, reverses_donation_id uuid references donations unique, created_at timestamptz not null default now(), check ((reverses_donation_id is null and amount > 0) or (reverses_donation_id is not null and amount < 0)))`
  - `record_donation(p_person_id uuid, p_donor_name text, p_amount int, p_method payment_method, p_paid_on date, p_reference text default null, p_receipt_no text default null, p_received_by text default null, p_purpose text default null) returns uuid` (the batch id)
  - `reverse_donation(p_batch_id uuid, p_reason text) returns int`
  - `household_donations(p_house_no text) returns table (batch_id uuid, donor_name text, amount int, method text, paid_on date, purpose text, reversed boolean)`
  - `dashboard_donations() returns table (fy int, total int, n int)`
  - `record_payment(...)` unchanged signature; its duplicate reference/receipt check also looks at `donations`.

- [ ] **Step 1: Write the failing tests.** In `rls-smoke.sql` add, beside the other "unlinked ... (expect 0)" lines and asserts: `select 'unlinked donations (expect 0)', count(*) from donations;` plus asserts that anon has no privilege on `donations` and authenticated cannot insert/update/delete it. In `rls-admin.sql` add a `== donations` section (as admin `:A1`, using the existing fixtures `Seed Two`/`Dee Zero` at door `T2` linked to resident `:C1`, door `T3` for the "other door", unlinked `:E0` for the outsider-of-the-app case) asserting:
  - record for a linked person (amount 700, upi, reference `DON-1`) returns a uuid and writes `house_no = 'T2'`, `donor_name = 'Seed Two'`; it creates no `payments` and no `fee_charges` change (counts before/after equal);
  - record for an outsider (`p_person_id` null, name `'Mr Outside'`, cash 300, receipt `DR-1`, received_by `Treasurer`) has `house_no is null`;
  - rejected (`t.denied(..., 'P0001', ...)`): both person and name given; neither given; blank name `'  '`; amount 0; future date; upi without reference; cash without receipt or received-by; purpose longer than 120 chars; duplicate reference `DON-1`; reference `RWA-T2-O-2026` (already a payment); a later `record_payment` using reference `DON-1` is rejected too (check against a person who has dues);
  - as `:C1` (T2 resident): `household_donations('T2')` returns the 700 row with `reversed = false`; `household_donations('T3')` returns 0 rows; a direct `select * from donations` returns 0 rows; `record_donation(...)` and `reverse_donation(...)` raise `42501`/not allowed;
  - as `:A1`: `household_donations('T3')` works for admin; `reverse_donation(<batch>, 'typo')` returns 1; reason blank rejected; second reversal rejected; afterwards `household_donations('T2')` shows `reversed = true` and `dashboard_donations()` total equals the remaining donations only, `n` excludes the reversed one; as `:C1` and `:E0` `dashboard_donations()` returns 0 rows.

- [ ] **Step 2: Run** `bash scripts/db-test.sh`. Expected: FAIL (relation "donations" does not exist) in `rls-smoke.sql`/`rls-admin.sql`.

- [ ] **Step 3: Write the migration** to satisfy the interfaces above. Rules: all three write/read functions are `security definer set search_path = public`; `record_donation` and `reverse_donation` raise `not allowed: admins only` unless `is_admin()`; validation messages mirror `record_payment` (`amount must be more than zero`, `payment date cannot be in the future`, `bank reference is required`, `receipt number and received-by name are required for cash`, `this reference or receipt number is already recorded`) plus `give either a resident or a donor name, not both` and `a donor name is required`. Donor name for a linked person is copied from `people.full_name`; `house_no` from `people.house_no`. Duplicate check: same advisory lock key as `record_payment` (`hashtext(method||'|'||coalesce(ref, receipt))`), and the existing "not already recorded and not reversed" test run against **both** `payments` and `donations`. Re-create `record_payment` with `create or replace` copying its current body from `20261212162333_record_payments_and_new_members.sql` and extending only that duplicate `exists (...)` to also test `donations` the same way. `reverse_donation` mirrors `reverse_payment` (negative rows via `reverses_donation_id`, same `batch_id` rule, new batch id for the reversal rows, `paid_on` copied from the original, `note` = reason). `household_donations` gate: `can_view_house_fees(p_house_no)`; returns positive rows with `house_no = p_house_no`, `reversed` = a reversal row exists. `dashboard_donations`: one row only when `is_admin()`: `fy = current_fy()`, `total = sum(amount)` and `n = count of positive, unreversed rows` over rows whose `current_fy(paid_on) = current_fy()`. Audit rows: `log_action('donation_recorded', 'donations', batch::text, jsonb with person_id, donor_name, amount, method, reference, receipt_no, received_by, paid_on, purpose)` and `log_action('donation_reversed', ...)` with reason. Table: RLS enabled; policy `donations_read ... for select to authenticated using (is_admin() or is_auditor())`; `grant select on donations to authenticated`.

- [ ] **Step 4: Run** `bash scripts/db-test.sh`. Expected: `ALL ADMIN-PATH CHECKS PASSED` and `DB TESTS PASSED`; every earlier assertion still passes (the `record_payment` change must not alter payment behaviour).

- [ ] **Step 5: Commit** `git add supabase/migrations/20261217120000_donations.sql supabase/tests/rls-smoke.sql supabase/tests/rls-admin.sql` — "feat: donations table and functions".

---

### Task 2: Web library (types, validation, ledger rows)

**Files:**
- Create: `web/src/lib/donations.ts`, `web/src/lib/donations.test.ts`

**Interfaces:**
- Consumes: `PayMode` from `./fees`.
- Produces:
  - `type DonationForm = { donorName: string; amount: string; mode: PayMode; paidOn: string; reference: string; receiptNo: string; receivedBy: string; purpose: string }`
  - `validateDonation(f: DonationForm, hasPerson: boolean, today: string): string | null` (same wording as `validatePayment` for amount/date/reference/cash fields, no "more than dues" rule; `hasPerson === false` needs a non-blank `donorName`; purpose over 120 characters rejected).
  - `type DonationRow = { id: string; batch_id: string; donor_name: string; house_no: string | null; amount: number; method: string; paid_on: string; purpose: string | null; reverses_donation_id: string | null; created_at: string }`
  - `type LedgerDonation = { batch_id: string; donor_name: string; house_no: string | null; amount: number; method: string; paid_on: string; purpose: string | null; reversed: boolean }`
  - `donationLedger(rows: DonationRow[]): LedgerDonation[]`: drops reversal rows, marks a batch `reversed` when a reversal row points at one of its rows, keeps input order.

- [ ] **Step 1: Write failing tests** in `donations.test.ts`: `validateDonation` accepts a good UPI form and a good cash form; rejects amount `'0'`, `'12.5'`, `''`; future date; missing UPI reference; cash missing receipt or received-by; outsider with `'   '` name (but the same form with `hasPerson = true` passes); purpose of 121 characters; and an amount larger than any "dues" is fine. `donationLedger`: a positive row plus its reversal row yields one entry with `reversed: true`; an unreversed row `reversed: false`; order preserved.

- [ ] **Step 2: Run** `cd web && npm test`. Expected: the new tests FAIL (module not found).

- [ ] **Step 3: Implement** `donations.ts` per the interfaces.

- [ ] **Step 4: Run** `cd web && npm test`. Expected: all pass.

- [ ] **Step 5: Commit** `git add web/src/lib/donations.ts web/src/lib/donations.test.ts` — "feat: donation form validation and ledger helper".

---

### Task 3: Record a donation from the quick-payment sheet

**Files:**
- Create: `web/src/pages/DonationForm.tsx`
- Modify: `web/src/components/QuickPaymentFab.tsx`

**Interfaces:**
- Consumes: `validateDonation`, `DonationForm` type (Task 2); `record_donation` (Task 1); `household_detail(p_house_no)` (existing, returns `person_id`, `full_name`, `is_head`, …).
- Produces: `DonationFormView({ personId, donorName, onDone, onCancel })` default export of `DonationForm.tsx` (a form like `RecordPayment`: amount, mode, date, reference or receipt/received-by, purpose; submits `record_donation` with `p_person_id` when `personId` is set, else `p_donor_name`).

- [ ] **Step 1: Implement `DonationForm.tsx`** modelled on `RecordPayment.tsx` (same field labels and error styling, button "Save donation"), using `validateDonation` before calling the RPC.

- [ ] **Step 2: Extend `QuickPaymentFab.tsx`.** The first step becomes a choice: `Subscription` (existing flow, unchanged) or `Donation`. Donation steps: (a) door number optional with a name field ("Leave the door empty for someone outside the colony"): door given → `household_detail` and a pick list of every person at that door (not only those with dues; "No people listed at door X" error when none), door empty → name required; (b) `DonationFormView`; (c) the existing done step with text "Donation saved for {name}." Cancel/"Different door" return to the choice step; `close` and `again` reset to it. Keep the `autoFocus` door field behaviour and the bottom-sheet wrapper (`pay-sheet`).

- [ ] **Step 3: Verify:** `cd web && npm run lint && npm run build && npm test`. Expected: clean. Manual check (admin session needed, otherwise say it was not possible and leave it to the ship checklist): choose Donation, door of a household with nothing due, pick a person, save.

- [ ] **Step 4: Commit** `git add web/src/pages/DonationForm.tsx web/src/components/QuickPaymentFab.tsx` — "feat: record a donation from the quick-payment sheet".

---

### Task 4: Admin Donations section (list and reverse)

**Files:**
- Create: `web/src/pages/DonationsSection.tsx`
- Modify: `web/src/pages/Admin.tsx`

**Interfaces:**
- Consumes: `donationLedger`, `DonationRow` (Task 2); `reverse_donation` (Task 1); `AdminSection` component (`web/src/components/AdminSection`, as used by `AdminsSection.tsx`).
- Produces: default export `DonationsSection()` rendered in `Admin.tsx` after `ListingsSection`.

- [ ] **Step 1: Implement `DonationsSection.tsx`:** load `supabase.from('donations').select(...)` ordered by `created_at` desc, limit 200, run through `donationLedger`, show the latest 50 as "date · donor (door) · Rs amount · method · purpose", a "Reversed" tag, and for unreversed rows a Reverse button opening a reason input with Confirm (as `PaymentHistory.tsx` does), calling `reverse_donation` then reloading. Empty state "No donations recorded yet."

- [ ] **Step 2: Add** `<DonationsSection />` to `Admin.tsx`.

- [ ] **Step 3: Verify:** `cd web && npm run lint && npm run build && npm test`. Expected: clean.

- [ ] **Step 4: Commit** `git add web/src/pages/DonationsSection.tsx web/src/pages/Admin.tsx` — "feat: Admin donations list with reversal".

---

### Task 5: Household and dashboard views

**Files:**
- Create: `web/src/pages/DoorDonations.tsx`, `web/src/pages/DonationsCard.tsx`
- Modify: `web/src/pages/Home.tsx`, `web/src/pages/Dashboard.tsx`

**Interfaces:**
- Consumes: `household_donations(p_house_no)`, `dashboard_donations()` (Task 1); `formatDate` from `../lib/fees`.
- Produces: `DoorDonations({ houseNo }: { houseNo: string })` renders nothing when the door has no donations, else a card "Donations" listing date, amount, purpose and a "Reversed" tag; `DonationsCard()` renders "Donations this year: Rs {total} ({n})" and nothing for a non-admin (empty result).

- [ ] **Step 1: Implement both components** (load on mount, local state only, errors shown as a muted line, no throw).

- [ ] **Step 2: Wire in:** `Home.tsx` renders `<DoorDonations key={h} houseNo={h} />` right after each `<DoorDue>`; `Dashboard.tsx` renders `<DonationsCard />` on the Overview tab under the headline tiles.

- [ ] **Step 3: Verify:** `cd web && npm run lint && npm run build && npm test`. Expected: clean.

- [ ] **Step 4: Commit** `git add web/src/pages/DoorDonations.tsx web/src/pages/DonationsCard.tsx web/src/pages/Home.tsx web/src/pages/Dashboard.tsx` — "feat: household donations on Home and a dashboard total".

---

### Task 6: Docs

**Files:**
- Modify: `CLAUDE.md`

- [ ] **Step 1:** Add a "Donations" bullet under "Decisions already made", pointing at the spec: separate append-only `donations` table, admin-recorded (resident or outsider), same reference/receipt rules and reversals as payments, one reference unusable twice across payments and donations, a household sees only its own donations on Home, dashboard shows the year's total, no 80G receipts or online donate page, donations never affect fees or badges.
- [ ] **Step 2: Commit** `git add CLAUDE.md` — "docs: donations decided".

---

## Ship checklist (not part of the tasks; Vinay decides when)

1. Apply the migration to `kdkdwvyqowxfpwpqpwxi`, rename the file to the recorded version, merge, then `node scripts/deploy.mjs`. 2. As admin: record a donation for a resident and for an outsider, see them in Admin and the dashboard card, reverse one. 3. As that resident: the donation shows on Home; another door's does not.
