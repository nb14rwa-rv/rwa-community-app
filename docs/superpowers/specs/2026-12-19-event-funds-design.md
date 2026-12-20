# Event funds: donations tagged to an event, expenses, reimbursements, documents

Date: 2026-12-19. Status: decided with Vinay in conversation; first event is Rangachaitanya 2027.

## Intent
Donations are already recorded (`2026-12-17-donations-design.md`) but cannot be tied to an event, and nothing records what the association spends. The committee needs to answer "how much came in for this event, how much went out, what is left", show residents the totals, keep bills and quotations, and track volunteers who paid from their own pocket.

## Decisions (Vinay, 2026-12-19)
- Residents see per-event totals (collected, spent, balance): never names, doors or individual entries. Actuals only, no target.
- Any admin records expenses. No approval limit.
- Expenses are paid by the association (the Treasurer's cash, or UPI/bank from the association account) or by a volunteer from their own pocket, to be reimbursed later.
- Bills are not mandatory (petty cash).
- Everything stays a donation; there is no separate sponsorship type. A donation may be tagged to an event, otherwise it is general funds.
- A household still sees only its own donations (door page / Home, under the subscription details), now with the event name. Other members never see them; admins do.
- Documents (bills, vouchers, quotations, estimates, purchase orders, other) are uploaded through the app to Google Drive, in a private folder owned by `nb14.rwa@gmail.com`. This reverses "no receipt photos" for expenses only; payments and donations are unchanged. Audit reports and the documents residents read stay in the RWA tab and the `audit-reports` bucket.
- Closing an event carries the leftover balance (or shortfall) to general funds.
- Google Cloud OAuth is acceptable only if no credit card is added. If Google asks for one, fall back to pasting a Drive link.

## Non-goals
- No bank-statement reconciliation, no budgets or targets, no per-donor reporting, no 80G, no resident-facing donor list (unchanged).
- Fees, badges, dues and the dashboard's fee figures are untouched: donations and expenses never touch `fee_charges` or `payments`.

## Design

### Data
- `events` gets `funds_closed_on date`, `funds_closed_by uuid`, `funds_carried int` (balance moved to general funds on closing; negative for a shortfall). All null while open.
- `donations.event_id uuid references events` (nullable = general funds).
- `expenses` (append-only; RLS on; select for admins only; no insert/update/delete grant for anyone): `id`, `batch_id`, `event_id` (nullable = general), `amount` (whole rupees, negative on a reversal), `spent_on`, `category` (stage, food, sound_light, printing, decor, performers, transport, supplies, other), `payee`, `description` (required, at least 10 characters, my call: it is what makes a bill-less spend explainable), `bill_no` (optional), `petty_cash boolean`, `paid_by_kind` (`association` | `volunteer`), `method` (`cash`, `upi`, `bank_transfer`), `paid_by_name` (required: the Treasurer or the volunteer), `reference` (required for UPI/bank when the association paid; optional when a volunteer paid), `recorded_by`, `note` (reason on a reversal), `reverses_expense_id` (unique when set), `created_at`.
- `expense_reimbursements` (append-only, admin select): `id`, `expense_id`, `amount`, `paid_on`, `method`, `reference` (required for UPI/bank), `paid_by_name`, `recorded_by`, `note`, `reverses_id` (unique when set), `created_at`. Only for `paid_by_kind = 'volunteer'` expenses. At most one live reimbursement per expense, for exactly the expense amount.
- `cash_deposits` (append-only, admin select): `id`, `event_id` (nullable), `amount`, `deposited_on`, `reference` (bank deposit slip or reference, required), `recorded_by`, `note`, `reverses_id`.
- `fund_documents` (admin select; written only by the Edge Function with the service role, never by `authenticated`): `id`, `doc_type` (bill, voucher, quotation, estimate, purchase_order, other), `title`, `drive_file_id` (null when only a link), `link_url`, `file_name`, `mime_type`, `size_bytes`, `event_id`, `expense_id`, `donation_batch_id` (all nullable), `uploaded_by`, `created_at`. One of `drive_file_id` or `link_url` is set.
- Every new table: RLS on, explicit `grant select ... to authenticated`, a line in `supabase/tests/rls-smoke.sql`, nothing granted to `anon`.

### Money arithmetic
- Event (or general) **collected** = net donations tagged to it. **Spent** = net expenses on it. **Balance** = collected - spent.
- A volunteer-paid expense counts as spent immediately, even before reimbursement, so the balance is the truth the association owes. Open reimbursements are a separate to-do figure.
- **General funds** = untagged donations - untagged expenses + the sum of `funds_carried` over closed events.
- A closed event shows balance 0 (`funds_carried` moved it).
- **Cash in hand** (admin ledger only) for an event or general = cash donations - cash expenses the association paid - cash reimbursements - cash deposits (all net of reversals).

### Functions (all `security definer`, admin only unless stated, all audited)
- `record_donation(..., p_event_id uuid default null)`: re-created with one extra optional argument. A closed event is rejected. The duplicate reference/receipt rule is unchanged.
- `record_expense(...)`, `reverse_expense(batch_id, reason)`: a reversal of a reimbursed expense also reverses its live reimbursement. A closed event is rejected.
- `record_reimbursement(expense_id, paid_on, method, reference, paid_by_name)`, `reverse_reimbursement(id, reason)`.
- `record_cash_deposit(...)`, `reverse_cash_deposit(id, reason)`.
- `close_event_funds(event_id)`: sets the three `events` columns, carrying the balance. Refuses while volunteer reimbursements for the event are still open (they must be paid or reversed first, so the carried figure is final). `reopen_event_funds(event_id)` clears them; audited.
- `event_funds_summary()`: any signed-in verified resident or admin. One row per event that has any donation or expense, plus a general row: title, starts_on, closed, collected, spent, balance. Totals only.
- `event_ledger(event_id)`: admin only. Every in and out entry for the event, category totals, open reimbursements, cash in hand.
- `household_donations(p_house_no)` is re-created to also return the event title.
- `dashboard_donations()` is unchanged.

### Google Drive
- One Edge Function `fund-documents` (verifies the caller is an admin from their Supabase JWT) with three actions: upload, open (returns a short-lived download stream or link), delete. It acts as `nb14.rwa@gmail.com` with a refresh token kept in Supabase secrets and the narrow `drive.file` scope, so no other admin needs Drive access.
- Residents never receive a Drive link. Files are never shared by link.
- Max 10 MB per file (free tier), PDF or image.
- If the token is revoked, uploads fail with a plain message and the super admin re-authorizes. The consent screen must be "In production" or the refresh token expires after 7 days.
- Fallback, built first: an admin pastes a Drive share link and a title; stored as `link_url`.
- As built (2026-12-20): a service account cannot be used, because it has no Drive storage quota on a personal Gmail (Google returns "Service Accounts do not have storage quota"). Instead a Desktop OAuth client in the Google Cloud project `nb14-rwa-docs` (no billing, consent screen External, In production, scope `drive.file`) gives a refresh token for `nb14.rwa@gmail.com`. Secrets `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN` and `DRIVE_FOLDER_ID` (a folder the app itself created, "NB14 RWA fund documents") live in Supabase Edge Function secrets only.
- The function calls the database as the signed-in admin (no service-role key): `add_fund_file` and `remove_fund_file` check `is_admin()`, validate and write the audit log. Files are PDF, JPG, PNG or WebP up to 10 MB, checked by type and by their first bytes. The database refusing an entry deletes the Drive file again, so no orphans. To re-authorize after a revoked token, run a loopback OAuth flow for the same client and replace `GOOGLE_REFRESH_TOKEN`.

### UI
- Admin page: "Event funds" section: choose an event (or General), see the ledger, collected/spent/balance, cash in hand, open reimbursements; add expense, mark reimbursement paid, add a cash deposit, attach documents, close or reopen.
- Quick-payment "Donation" path: optional event picker (open events, default the nearest upcoming or latest unclosed).
- RWA tab: a "Funds" card: per event collected / spent / balance.
- Door page / Home donations list: shows the event name.
- Dashboard: unchanged.

## Left to the builder (my calls)
- Fixed expense category list above; description always at least 10 characters.
- A closing statement is the admin ledger view with a print stylesheet, not a generated PDF.
- Old donations stay untagged (general) until an admin edits the tag by hand in SQL; there is no tag-editing screen (a mistake is a reversal and a re-entry).
- A resident-visible total can reveal the size of a single donation to an event, though never who gave it. Accepted.
