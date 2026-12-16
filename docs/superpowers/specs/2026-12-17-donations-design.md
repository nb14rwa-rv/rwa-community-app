# Donations

Date: 2026-12-17. Status: draft for Vinay's approval.

## Intent
The association accepts donations apart from the fees. Residents and outsiders both give. Admins need to record them, correct mistakes, and see a total; a resident should see what their own household has given.

## Goals
- An admin records a donation from the quick-payment button: pick **Subscription** or **Donation**.
- Donor is either a person on the roll (found by door number) or a typed name for someone outside. A resident's donation is recorded against their person and door but never touches their subscription, membership or any fee charge.
- Same integrity rules as payments: admin-only writes, append-only, UPI/bank need a bank reference, cash needs the paper receipt number and the received-by name, a mistake is corrected by a reversal with a reason, everything is audited.
- A resident sees their own household's donations on Home (date, amount, purpose, "Reversed" tag), nothing about other doors.
- The dashboard shows a donations figure for the current financial year, separate from fee collections.

## Non-goals / anti-goals
- No tax (80G) receipts, no online donate page, no payment gateway, no recurring donations.
- No resident-facing or public donor list, no totals shown to residents, no ranking.
- A donation must never change subscription badges, "outstanding" amounts, dues checks or life-membership status.
- No receipt photos (same rule as payments).

## Design
- **Table `donations`** (append-only; RLS on; line in `supabase/tests/rls-smoke.sql`; `grant select ... to authenticated`, no insert/update/delete for any signed-in role; never granted to `anon`). Columns: `id`, `batch_id` (one recording event), `person_id` (null for an outsider), `house_no` (the person's door when linked, else null), `donor_name` (not null: the person's name copied at the time, or the typed name), `amount` (whole rupees; negative on a reversal), `method` (`payment_method`: upi, bank_transfer, cash), `reference`, `receipt_no`, `received_by_name`, `paid_on`, `purpose` (optional, up to 120 chars), `note` (reversal reason), `recorded_by`, `reverses_donation_id` (unique when set), `created_at`. Select policy: admin or auditor only.
- **`record_donation(p_person_id uuid, p_donor_name text, p_amount int, p_method payment_method, p_paid_on date, p_reference text, p_receipt_no text, p_received_by text, p_purpose text) returns uuid`**: admin only. Either `p_person_id` or a non-blank `p_donor_name`, not both. Same validation messages as `record_payment` (amount > 0, no future date, reference/receipt/received-by rules). A bank reference or cash receipt number already recorded and not reversed, **in either `payments` or `donations`**, is rejected. Writes an audit row `donation_recorded`.
- **`reverse_donation(p_batch_id uuid, p_reason text) returns int`**: admin only, reason required, writes negative rows, audit row `donation_reversed`.
- **`record_payment`** gets one change: its duplicate reference/receipt check also looks at `donations` (so one bank reference cannot be used once as a payment and once as a donation).
- **`household_donations(p_house_no text)`**: returns that door's donations (batch, donor name, amount, method, paid_on, purpose, reversed flag); rows only when `can_view_house_fees(p_house_no)` (own household or admin). `authenticated` only.
- **`dashboard_donations()`**: admin only; current financial year (`current_fy()`) net total and count.
- **UI:**
  - Quick-payment button: first step "Subscription / Donation". Donation path: door number optional ("leave empty for someone outside"); with a door, pick any person at that door (not only those with dues); without, type a name. Then the donation form (amount, UPI/bank/cash with the same fields as the payment form, date, purpose) and a done step.
  - Admin page: a "Donations" section listing the latest 50 with a Reverse action (reason required).
  - Home: under each door's subscription card, "Donations" list when that door has any.
  - Dashboard: one card "Donations this year".
- **Docs:** `CLAUDE.md` gets a "Donations" decision line pointing here.

## Approaches considered
1. **Reuse `payments` with a fake charge per donation.** Reuses recording, history and reversal, but pollutes `fee_charges`, and every outstanding, badge and dashboard query would need to exclude donations. Rejected: puts the trusted subscription numbers at risk.
2. **Make `payments.charge_id` nullable.** Same risk, plus loosens the RLS and the append-only checks on the table that matters most. Rejected.
3. **Separate append-only `donations` table (chosen).** More code to write, no effect on fees.

## Constraints
Free tiers only. Migration filename uses the version Supabase records when applied. Apply and test through `bash scripts/db-test.sh`. New table needs RLS and an explicit `grant ... to authenticated` in the same migration (`rls-admin.sql` fails otherwise).

## Left to the builder (my calls, flagged)
- Purpose is free text, trimmed, blank treated as none (my call).
- A reversed donation stays visible to the household with a "Reversed" tag, as in payment history (my call).
- Donations are not included in `last_payment_on` on the dashboard (it stays about fee payments).
- Deploy: apply the migration and deploy the web change together, like the last change.
