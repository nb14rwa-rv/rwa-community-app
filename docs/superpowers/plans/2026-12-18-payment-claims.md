# "I've paid" Payment Claims Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A resident who has paid by UPI can submit a claim (amount, transaction reference, date); it shows as "Awaiting confirmation" until an admin confirms (which records the payment) or rejects it.

**Architecture:** One new append-only table `payment_claims` written only through `SECURITY DEFINER` functions. `confirm_payment_claim` calls the existing `record_payment` in the same transaction, so all payment rules, allocation and audit stay in one place. The web app adds pure helpers in `web/src/lib/claims.ts` (unit-tested), a resident form and status card inside `SubscriptionTab`, and an admin queue section on the Admin page.

**Tech Stack:** Supabase Postgres (plpgsql, RLS), React + Vite + TypeScript, `node:test` for `web/src/lib/*.test.ts`, SQL tests in `supabase/tests/`.

**Spec:** `docs/superpowers/specs/2026-12-18-payment-claims-design.md`

## Global Constraints

- Free tier only; no new dependencies.
- A claim never changes dues, the green/red badge, or dashboard figures. Only a confirmed claim does, by calling `record_payment`.
- No receipt photo upload in the app. The receipt goes by WhatsApp to the committee number `ASSOCIATION_WHATSAPP` (`919731344233`, display `+91 97313 44233`) from `web/src/lib/services.ts`. No new setting.
- Confirmation time shown to residents: "within 7 days" (display text only; nothing auto-expires or auto-confirms).
- Reference is free text: trimmed, at least 6 letters/digits (non-alphanumeric characters do not count toward the 6). No 12-digit rule.
- No limit on the number of claims per person; the sum of a person's pending claims cannot exceed what they owe.
- The same reference cannot appear on a non-reversed payment, a non-reversed donation, or another pending claim (compare case-insensitively, trimmed). A rejected claim's reference may be used again.
- New table: RLS in the same migration, explicit `grant select ... to authenticated` only (never `anon`), a line in `supabase/tests/rls-smoke.sql`, and `rls-admin.sql` must still pass. Functions: `revoke execute ... from public, anon` then `grant execute ... to authenticated`.
- Migration file is named with the version Supabase records when applied.
- Match the existing glass theme: reuse `fee-card`, `record-form`, `tag`, `pay-cta`, `unpaid`/`paid` classes and CSS variables (`--accent`, `--good`, `--bad`, `--warn`, `--ink`, `--line`, `--r-card`, `--r-ctl`). Tap targets at least 44px. No new colours, no animations (motion tests audit CSS).
- Work on branch `feat/payment-claims`. Do not deploy; stop at a PR.

## Review Focus

- Same reference claimed twice, or equal to one already on a payment/donation (also different case/spaces): rejected with a clear message.
- A resident submitting for a person in another household: rejected.
- Confirming a claim whose person's dues were cleared meanwhile (e.g. admin recorded the payment directly): confirm fails, claim stays pending, nothing half-recorded.
- Two admins confirming the same claim at once: one wins, the other gets "already decided".
- Claim for more than the unclaimed dues (including a second claim when the first is pending): rejected.
- A rejected claim shows its reason to the resident, the due returns, and they can resubmit.

---

### Task 1: Database — table, functions, tests

**Files:**
- Create: `supabase/migrations/20261218000000_payment_claims.sql` (rename to the version Supabase records in Task 5)
- Modify: `supabase/tests/rls-admin.sql`, `supabase/tests/rls-smoke.sql`

**Interfaces:**
- Produces (used by Tasks 3 and 4):
  - table `payment_claims(id uuid pk, person_id uuid not null references people, claimed_by uuid not null references auth.users, amount int not null check (amount > 0), upi_ref text not null, paid_on date not null, status text not null default 'pending' check (status in ('pending','confirmed','rejected')), reject_reason text, payment_batch_id uuid, created_at timestamptz not null default now(), decided_by uuid references auth.users, decided_at timestamptz)`. Select policy: admins only. Grant select to authenticated; no insert/update/delete.
  - `submit_payment_claim(p_person_id uuid, p_amount int, p_upi_ref text, p_paid_on date) returns uuid`
  - `confirm_payment_claim(p_claim_id uuid, p_amount int, p_paid_on date) returns uuid` (returns the payment batch id)
  - `reject_payment_claim(p_claim_id uuid, p_reason text) returns void`
  - `household_payment_claims(p_house_no text) returns table (id uuid, person_id uuid, amount int, upi_ref text, paid_on date, status text, reject_reason text, created_at timestamptz)`: caller must pass `can_view_house_fees(p_house_no)`; returns every pending claim for people charged at that door, plus, per person, the latest claim only if it is `rejected` and no pending claim exists.
  - `admin_payment_claims() returns table (id uuid, person_id uuid, full_name text, house_no text, payer_kind text, amount int, upi_ref text, paid_on date, created_at timestamptz, dues int)`: admins only; pending claims, oldest first; `dues` is the person's current outstanding total.

- [ ] **Step 1: Write failing admin-path tests** in `rls-admin.sql` (new `-- payment claims` block using the file's `t.ok` / `t.denied` helpers and its existing fixtures with dues; follow how the `record_payment` tests at lines ~277-308 and the resident/outsider role switches at ~1397 pick users). Assertions:
  - household member submits for a person at their own door → row `pending`
  - same member submits for a person at another door → denied
  - outsider/unlinked user → denied; anon → `42501`
  - reference `'abc'` (fewer than 6 letters/digits) → denied; `' UTR123456 '` stored trimmed
  - same reference again, in other case, while pending → denied; reference equal to an existing non-reversed payment's reference and to a donation's reference → denied
  - amount above dues minus pending → denied; two claims whose total equals dues → both allowed
  - future `paid_on` → denied
  - resident calling `confirm_payment_claim` / `reject_payment_claim` / `admin_payment_claims` → denied (`admins only`)
  - admin `reject_payment_claim` with blank reason → denied; with reason → status `rejected`; the same reference can then be submitted again
  - admin `confirm_payment_claim` → status `confirmed`, `payment_batch_id` set, a `payments` row exists with method `upi` and the claim's reference, dues reduced; confirming again → denied (`already decided`)
  - confirm when dues were cleared meanwhile (record the payment directly first) → denied and the claim is still `pending`
  - `household_payment_claims` returns own door's claims to its member, nothing for another door, includes a rejected claim only while no newer pending one exists
  - direct `insert`/`update`/`delete` on `payment_claims` by `authenticated` → denied
- [ ] **Step 2: Add smoke lines** to `rls-smoke.sql` next to the donations block: anon/authenticated have no write privileges on `payment_claims`, unlinked user reads 0 rows, anon cannot execute any of the five functions.
- [ ] **Step 3: Run `bash scripts/db-test.sh`** — expect `FAIL` on the new block (functions do not exist).
- [ ] **Step 4: Write the migration.** Constraints and behaviour:
  - `submit_payment_claim`: allowed if `is_admin()` or the person has a `fee_charges` row with `house_no in (select my_house_nos())`. Normalise the reference with `btrim`; require at least 6 `[A-Za-z0-9]` characters. Serialise with `pg_advisory_xact_lock(hashtext('claim|' || lower(ref)))` and `for update` on the `people` row. Unclaimed dues = person's outstanding total (same query shape as in `record_payment`) minus the sum of that person's pending claims. Duplicate check as in Global Constraints. Write `log_action('payment_claim_submitted', 'payment_claims', id, ...)`.
  - `confirm_payment_claim`: admins only; `select ... for update` the claim, must be `pending` (else `already decided`); `perform`/assign `record_payment(person_id, p_amount, 'upi', p_paid_on, upi_ref)` (it enforces amount ≤ dues, no future date, no duplicate reference); then set status, `payment_batch_id`, `decided_by`, `decided_at`; `log_action('payment_claim_confirmed', ...)`. Any exception rolls back everything.
  - `reject_payment_claim`: admins only; reason required (trimmed); must be `pending`; `log_action('payment_claim_rejected', ...)`.
  - Rows are never deleted.
- [ ] **Step 5: Run `bash scripts/db-test.sh`** — expect `DB TESTS PASSED` and every new assertion green.
- [ ] **Step 6: Commit** `git add supabase/ && git commit -m "feat: payment claims table and functions"`.

---

### Task 2: Client helpers (pure, unit-tested)

**Files:**
- Create: `web/src/lib/claims.ts`, `web/src/lib/claims.test.ts`

**Interfaces:**
- Produces (used by Tasks 3 and 4), all exported from `claims.ts`:
  - `type ClaimStatus = 'pending' | 'confirmed' | 'rejected'`
  - `type ClaimRow = { id: string; person_id: string; amount: number; upi_ref: string; paid_on: string; status: ClaimStatus; reject_reason: string | null; created_at: string }`
  - `const CONFIRM_WITHIN_DAYS = 7`
  - `type ClaimForm = { amount: string; reference: string; paidOn: string }`
  - `validateClaim(f: ClaimForm, claimable: number, today: string): string | null` (mirrors the server; messages: whole-rupee amount, "more than the unclaimed dues (Rs N)", choose a date, date not in the future, "Enter the transaction reference from your payment app (at least 6 letters or digits).")
  - `pendingTotal(claims: ClaimRow[], personId: string): number`
  - `claimableAmount(due: number, claims: ClaimRow[], personId: string): number` (never negative)
  - `latestRejected(claims: ClaimRow[], personId: string): ClaimRow | null` (only when that person has no pending claim)
  - `claimAgeDays(createdAt: string, now: Date): number` (whole days, floor)
  - `isOverdueClaim(createdAt: string, now: Date): boolean` (age greater than `CONFIRM_WITHIN_DAYS`)
  - `claimWhatsappUrl(a: { personName: string; houseNo: string; amount: number; reference: string }): string` (`https://wa.me/${ASSOCIATION_WHATSAPP}?text=` + encoded message containing door, name, amount and reference, asking to attach the UPI receipt)

- [ ] **Step 1: Write failing tests** in `claims.test.ts` (node:test): `validateClaim` returns null for `{amount:'500', reference:'UTR123456', paidOn:'2026-12-18'}` with claimable 1000; flags `'abc'`, `'12-34'` (only 4 alphanumerics), blank, amount `'0'`, `'1.5'`, amount 1200 over claimable 1000, future date; `pendingTotal` sums only that person's pending rows; `claimableAmount(1000, [pending 400], p)` is 600 and `claimableAmount(1000,[pending 1500],p)` is 0; `latestRejected` returns the newest rejected row only if no pending row exists for the person; `claimAgeDays`/`isOverdueClaim` at 7 days (false) vs 8 days (true); `claimWhatsappUrl` starts with `https://wa.me/919731344233?text=` and the decoded text contains the door, amount and reference.
- [ ] **Step 2: Run `cd web && npm test`** — expect FAIL (module missing).
- [ ] **Step 3: Implement `claims.ts`** per the signatures above.
- [ ] **Step 4: Run `cd web && npm test`** — expect all pass.
- [ ] **Step 5: Commit** `git add web/src/lib/claims.ts web/src/lib/claims.test.ts && git commit -m "feat: payment claim helpers"`.

---

### Task 3: Resident screens

**Files:**
- Create: `web/src/lib/useHouseholdClaims.ts`, `web/src/pages/ClaimPaid.tsx`, `web/src/pages/ClaimStatus.tsx`
- Modify: `web/src/pages/SubscriptionTab.tsx`, `web/src/pages/HouseholdDetail.tsx` (pass `houseNo`), `web/src/pages/subscription.css`

**Interfaces:**
- Consumes: `ClaimRow`, `validateClaim`, `pendingTotal`, `claimableAmount`, `latestRejected`, `claimWhatsappUrl`, `CONFIRM_WITHIN_DAYS` from Task 2; RPCs `household_payment_claims`, `submit_payment_claim` from Task 1.
- Produces:
  - `useHouseholdClaims(houseNo: string): { claims: ClaimRow[]; status: 'loading' | 'ready' | 'error'; reload: () => void }` — state only, never stored (see `no-persistence.test.ts`); same shape of load/cancel logic as `useHouseholdFees`.
  - `<ClaimPaid personId: string, personName: string, houseNo: string, claimable: number, onDone: () => void />` — form: amount (prefilled `claimable`), transaction reference, payment date (max today); validates with `validateClaim`; calls `submit_payment_claim`; shows server error text in the existing `error form-error` pattern; same markup/classes as `RecordPayment`.
  - `<ClaimStatus pending: ClaimRow[], rejected: ClaimRow | null, personName: string, houseNo: string />` — see copy below.
  - `SubscriptionTab` gains required prop `houseNo: string`.

- [ ] **Step 1: Implement `useHouseholdClaims`** (calls `household_payment_claims`; failure leaves `claims` empty and `status: 'error'` without blocking the rest of the page).
- [ ] **Step 2: Implement `ClaimPaid` and `ClaimStatus`** with this copy (spec-fixed):
  - Under the pay button/QR: "After paying, tap 'I've paid'. The committee confirms within 7 days. Please also send your UPI receipt to the RWA committee on WhatsApp +91 97313 44233."
  - Button label "I've paid" (icon `check`, `secondary press`) toggles `ClaimPaid`.
  - Pending: "Awaiting confirmation, submitted {formatDate}. We confirm within 7 days." plus amount and reference, and an `a.wa-btn` "Send receipt on WhatsApp" using `claimWhatsappUrl` (opens in new tab, `rel="noopener noreferrer"`, `WhatsAppIcon`). Use the `tag` look with `--warn` for the "Awaiting confirmation" state; do not use `--bad`/`--good`.
  - Rejected: "Not confirmed: {reject_reason}. You can submit again." and the "I've paid" button returns.
- [ ] **Step 3: Wire into `SubscriptionTab`.** Per person group: `claimable = claimableAmount(due, claims, personId)`; `PayQr` and the "I've paid" button show when `claimable > 0 && vpa !== ''`, with `PayQr` amount `claimable`; when `due > 0 && claimable === 0` show only the status card. `outstandingTotal` and the hero stay as they are, but add a muted line "Rs {total pending} awaiting confirmation" under it when any pending claim exists. `HouseholdDetail` passes `houseNo`. After a successful claim, call `reload`.
- [ ] **Step 4: Add CSS** to `subscription.css` only, reusing existing variables and class patterns (`.claim-status`, `.claim-note`); check at 360px width that nothing overflows and wrapped text breaks (`overflow-wrap: anywhere` for the reference).
- [ ] **Step 5: Run `cd web && npm test && npm run lint && npm run build`** — expect all pass (including `motion-audit`, `contrast`, `no-persistence`).
- [ ] **Step 6: Commit** `git add web && git commit -m "feat: resident I've-paid claim and awaiting-confirmation status"`.

---

### Task 4: Admin queue

**Files:**
- Create: `web/src/pages/PaymentClaimsSection.tsx`
- Modify: `web/src/pages/Admin.tsx`, `web/src/pages/subscription.css` (only if a new class is needed)

**Interfaces:**
- Consumes: `isOverdueClaim`, `claimAgeDays`, `CONFIRM_WITHIN_DAYS` (Task 2); RPCs `admin_payment_claims`, `confirm_payment_claim`, `reject_payment_claim` (Task 1); `AdminSection` (`icon`, `title`, children) as used by `DonationsSection`.
- Produces: `<PaymentClaimsSection />`, placed first in `Admin.tsx` after `InvitesSection` and before `HouseholdRequestsSection`.

- [ ] **Step 1: Implement the section** in the style of `DonationsSection` (`AdminSection icon="indian-rupee" title="Payment claims"`, count of pending in the title or a `pill-warn` pill from `admin.css`). Each row: person, door, Owner/Tenant tag, amount, reference, payment date, "submitted N days ago"; rows older than 7 days get the `warn` treatment plus "Overdue". Two actions per row: **Confirm** (inline form: amount and date prefilled from the claim, reference shown read-only, calls `confirm_payment_claim`; server errors shown in place, row stays) and **Reject** (inline reason field, required, calls `reject_payment_claim`). After either, reload the list. Empty state: "No claims waiting."
- [ ] **Step 2: Add to `Admin.tsx`.**
- [ ] **Step 3: Run `cd web && npm test && npm run lint && npm run build`** — expect all pass.
- [ ] **Step 4: Commit** `git add web && git commit -m "feat: admin queue for payment claims"`.

---

### Task 5: Apply, verify in the app, document, PR

**Files:**
- Rename: the migration to the version Supabase records
- Modify: `CLAUDE.md` (one decision line: payment claims, date 2026-12-18, link to the spec)

- [ ] **Step 1: Apply the migration** with the Supabase MCP `apply_migration`, `project_id: kdkdwvyqowxfpwpqpwxi` passed explicitly; then `git mv` the file to the recorded version and commit.
- [ ] **Step 2: Run `bash scripts/db-test.sh`** again with the renamed file and `cd web && npm test && npm run lint && npm run build` — expect all green.
- [ ] **Step 3: Verify in a browser** (`cd web && npm run dev`, Claude in Chrome) as a resident with dues: pay panel text visible, "I've paid" submits, status turns to "Awaiting confirmation" with the WhatsApp button, dues/badge unchanged; as an admin: claim appears, Confirm turns the dues to paid, Reject shows its reason to the resident. Check 360px width and that the look matches the neighbouring cards. Report anything not actually seen.
- [ ] **Step 4: Update `CLAUDE.md`, commit, push branch `feat/payment-claims`, open a PR** against `nb14rwa-rv/rwa-community-app` (`gh ... --repo nb14rwa-rv/rwa-community-app`). Do not merge or deploy.
