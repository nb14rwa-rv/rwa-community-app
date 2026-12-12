# Record payments in the app, and add new members: design

Status: approved by the maintainer 2026-12-12 with the answers in "Decisions" below. Date: 2026-12-12.

## Intent and why

Payments reach the database only through the treasurer's import scripts. A resident who pays by UPI keeps seeing
"unpaid" until someone runs a script, and a new member's life-membership payment has nowhere to be recorded at all.
The maintainer's decisions in conversation: record payments in the app, both online (UPI, bank transfer) and offline
(cash); a cash payment is recorded by filling in a form, with **no receipt photo** (this supersedes "Cash needs a
receipt photo" in CLAUDE.md and the `payments_cash` check; update both on approval); an admin adds a new member, who
then pays one combined amount.

## Goals

- The treasurer records a payment in the app: person, amount, mode, date, and the mode's required reference.
- A payment covering several years is allocated to that person's oldest unpaid charges first. Partial amounts work.
- An admin adds a new member. The member sees one Pay button for membership plus this year's subscription.
- Recording the membership payment creates the open `LM` row in the same transaction (an owner), so the dashboard
  never counts unpaid people as life members.
- The paid status a resident sees updates as soon as the payment is recorded.

## Non-goals

- Receipt photos, file storage, any Supabase Storage bucket.
- Bank statement CSV upload and auto-matching (possible later; the UPI note format already supports it).
- A "deposited to bank" reconciliation field (possible later).
- Residents declaring that they have paid.
- Changing the historical import scripts. They stay for backfill.

## Anti-goals (a failure even if it works)

- Any edit or delete of a payment row. Corrections are reversal entries only.
- The same bank reference or the same cash receipt number recorded twice.
- A non-admin recording or reversing a payment, or an admin action with no audit row naming who did it.
- An unpaid new member counted as a life member on the dashboard.
- Residents seeing another household's payments, or any amounts beyond what the subscription tab already shows.

## Fee rules this relies on (from CLAUDE.md)

- One-time membership fee: life members (owners) only. Yearly subscription: life members and tenants.
- Rates come from `fee_rates` (Rs 500 before 2026, Rs 1000 from 2026). Vacant sites are not charged.
- Residents see paid or unpaid and their own amounts on the subscription tab; never anyone else's.

## Design

### Recording rules by mode

| Mode | Required | Unique |
|---|---|---|
| `upi`, `bank_transfer` | bank reference (UTR or bank ref), paid date | `(method, reference)` |
| `cash` | paper receipt number, received-by name, paid date | `(receipt_no)` among cash rows |

Uniqueness is enforced inside `record_payment` (under an advisory lock), not by a table index: one bank payment can
span several charges, so several rows legitimately share a reference. Rows of one payment share a `batch_id`, and
`reverse_payment` takes the batch id and reverses the whole payment. A reference can be recorded again after its
payment was reversed.

The existing `payments_cash` check (cash needs a photo path) is dropped. It is replaced by checks that the fields
above are present for each mode. `receipt_photo_path` stays as a nullable, unused column (no destructive change).
New column `received_by_name text` for cash. Unique indexes are partial. The migration first checks existing rows
for duplicates and, if any exist, the index applies to rows created after the migration only (decided at write
time from the real data, reported to the maintainer).

### Append-only with reversals

`payments.amount` may be negative only for a reversal row. New column `reverses_payment_id uuid references
payments`. A reversal has the negated amount, a mandatory reason (`note text`), and may be recorded once per
original. Paid status stays a sum over a charge's payments, so `household_fees` needs no change for this.
The `payments_admin` policy (which allowed any admin to edit or delete) is dropped and insert, update and delete are
revoked from `authenticated`; only the functions write. Admins and the auditor can still read.

### Functions (all `SECURITY DEFINER`, `revoke ... from public, anon`, `grant ... to authenticated`)

- `record_payment(p_person_id, p_amount, p_method, p_paid_on, p_reference, p_receipt_no, p_received_by)`:
  any admin (`is_admin()`), with `recorded_by = auth.uid()` and an audit row. Allocates the amount to the
  person's unpaid charges, oldest year first, membership before subscription within a year. Any remainder beyond
  all open charges is rejected (no unallocated money). In the same transaction, if a membership charge becomes
  fully paid and the person has no open `rwa_memberships` row, it inserts one (`LM` for an owner, `AM` for a
  tenant, `registered_on = p_paid_on`). Writes an audit row.
- `reverse_payment(p_batch_id, p_reason)`: any admin, audited; inserts the negating row. If the reversal makes a
  membership charge unpaid again, it does not end the `rwa_memberships` row automatically (reported to the admin
  instead; membership end is a committee decision).
- `admin_add_new_member(p_person_id, p_role)`: any admin. Owner: creates a membership charge and the current
  year's subscription charge. Tenant: subscription charge only. Amounts from `fee_rates`. Refuses if the person
  already has an open membership or an unpaid membership charge. It does not create the `rwa_memberships` row.
- `household_fees` also returns a person who has an unpaid membership charge, so a new member can see it.

All new tables or columns follow the CLAUDE.md rules. There are no new tables. `rls-smoke.sql` and `rls-admin.sql`
get cases for: a resident and an anonymous caller cannot call `record_payment` or `reverse_payment`; duplicate
reference and duplicate receipt number are rejected; an over-payment is rejected; a payment across two years
allocates oldest first; an owner's membership payment creates exactly one `LM` row and a second payment does not
create another; a reversal restores unpaid status; `anon` has no execute on any of these.

### UI

- Admin, per person with dues: "Record payment" opens a form: amount (prefilled with the outstanding), mode
  (UPI, bank transfer, cash), date (today), then the reference or receipt number and received-by name as the mode
  requires. Shown to every admin.
- Admin, per payment row: "Reverse" with a reason, any admin.
- Admin, per person with no membership: "Add as new member", owner or tenant.
- Resident side: unchanged apart from the new member's combined Pay button and note
  `RWA-<door>-<O|T>-LM-<year>` (already built in `combinedPaymentNote`).

## Decisions (maintainer, 2026-12-12)

1. Every admin can record and reverse payments. Each action is logged with who did it.
2. No second-person confirmation for cash.
3. Tenant memberships are type `AM`, as the dashboard already counts them.

## Risks

- Cash has no evidence beyond the paper receipt book. The unique receipt number, `received_by_name` and
  `recorded_by` are the audit trail; the receipt book must be kept.
- If the spreadsheet register remains the master while the app records payments, the two will drift. Cutover:
  from the approval date the app is the master; the spreadsheet is import-only for history.
- Applying the migration changes the live project. It is tested on the scratch Postgres first and the SQL is
  shown to the maintainer before it is applied.
