# RWA subscription tab on the household detail page (design)

Status: draft for approval, 2026-12-11. Builds on `2026-12-11-home-page-design.md`.

## Intent and why
Residents currently see no fee information. Vinay wants the household detail page (`/door?no=…`) to have two tabs,
**Family** (today's member list) and **RWA subscription**. The subscription tab shows, per paying member of the house,
which years are paid or unpaid, the amount still to pay, and a QR code to pay the RWA by UPI. The aim is that a
resident can see what they owe and pay it without asking the committee, and the treasurer can match each payment
to the bank CSV by its note.

## Goals
- Two tabs on the detail page. Family is unchanged. The subscription tab is shown only to a verified member of that
  household and to admins (the committee). On any other door there is no tab bar, just the family list as today.
- Subscription tab content, per member: year rows 2021-22 to 2026-27 with Paid / Unpaid, the amount due for unpaid
  years, and a total outstanding.
- A QR code (and a "Pay with UPI app" link) per unpaid line, a `upi://pay` URI with payee, amount and note
  `RWA-<door>-<O|T>-<year>` filled in, drawn in the browser.
- Import the receipts from `1. Site wise list 30112025.xlsx` as historical payments.

## Non-goals
- No screen to record or match payments (treasurer UI is a later feature). Until then payments are inserted by SQL.
- No amounts recovered from the old sheet. The sheet only has manual receipt numbers.
- No history before 2021-22 and no inferred arrears.
- No online payment gateway, no payment confirmation callback.
- Not shown to neighbours, not in the directory, not on the home cards.

## Anti-goals (would be a failure even if it works)
- Any path by which another household learns that a house is unpaid. That includes the new function, the QR note,
  and the tab's presence.
- A resident seeing a bigger arrears figure than is true because the data is stale (see Data caveat).

## Constraints (from CLAUDE.md, already decided)
- Free tiers only, MIT, no new paid service. One small MIT QR-code library is acceptable.
- Any new table needs RLS, an explicit `grant ... to authenticated`, and a line in `supabase/tests/rls-smoke.sql`.
  Anything public goes through a SECURITY DEFINER function; this feature is not public.
- Fees are per member: a one-time membership fee (life members) and a yearly subscription (life members and tenants),
  Rs 500 before 2026 and Rs 1000 from 2026. On a rented house both owner and tenant pay. Vacant sites are not charged.
- Decision change recorded here: the earlier rule "residents see only paid or unpaid, never amounts" is relaxed
  for a resident's own household only. Neighbours still see nothing. Vinay approved option A on 2026-12-11.
- Migration files are named with the version Supabase records when applied, and applied in order.
- Never commit resident data. The import SQL and the source workbook stay under gitignored `seed-data/`.

## Approaches considered
1. **Generate real `fee_charges` rows and read them through a new resident-safe function (chosen).** Charges exist per
   member per year; payments link to charges, so partial and matched payments work. Cost: a migration and an import.
2. Work out dues on the fly from memberships and rates. No generator, but payments link to a charge row, so matching
   and partial payments get fragile.
3. QR and current amount only. Cheapest, but no history.
Vinay's replies approved the direction (history from the real register, own household and committee only); the
approach itself is my recommendation and is chosen on that basis.

## Design

### Data
- Financial year label maps to the integer `year` column by its start year: 2021-22 to 2021, ... 2026-27 to 2026.
  Rates already say Rs 500 for years before 2026 and Rs 1000 from 2026, so 2021-22 to 2025-26 are Rs 500 and 2026-27
  is Rs 1000. (My call; confirm with the treasurer that rates match the real FY boundaries.)
- `fee_charges`: one subscription row per (person, year) for each member row in the register with M Type LM or AM
  and not marked vacant, for each of the six years. LM = owner (life member), AM = tenant (confirmed by Vinay).
  Both pay the yearly subscription. The one-time life membership fee (owners only) is NOT generated from the
  register: existing LMs already hold life membership, and the register has no data on that fee. It is created
  only when a new owner registers (later feature). Confirmed by Vinay 2026-12-11: anyone listed as LM has already paid.
- `fee_charges`: add `payer_kind text check (payer_kind in ('O','T'))`, nullable for old rows, set by the import.
- `payments`: add `receipt_no text` and `receipt_date date` (nullable), and a new `payment_method` value
  `legacy_receipt` for the import. The existing check (cash requires a photo) is untouched.
- Import mapping per register cell for a year column:
  - receipt pattern `n/ddmmyy` (also `(n/ddmmyy)` and one `n/dmmyyyy` variant): create a payment, amount = the
    charge amount (assumed from the rate, flagged by method `legacy_receipt`), `receipt_no`, `receipt_date`.
  - `NP`, `Pending`, or blank: no payment, so the charge shows Unpaid.
  - Any unparseable cell is reported and skipped, never guessed.
- The cell belongs to the named member on that row. Match to `people` by door number plus name using the existing
  `scripts/name-match.mjs`; unmatched or ambiguous rows go to a report for Vinay, not into the database.
- Data caveat: the file is dated 30 Nov 2025. Most 2025-26 and 2026-27 payments after that are missing, so those
  two years will show Unpaid for many who have paid. Vinay decided (2026-12-11): a missing entry means unpaid and
  due, so all six years show Unpaid with amounts, Pay buttons and a full total. He chose to import as-is and have
  the committee load the missing receipts afterwards. Mitigation only: the tab shows a line "Payments recorded up
  to <latest receipt date>" computed from the data, so a resident can see why a recent payment is missing.

### Database
- New SECURITY DEFINER function `household_fees(p_house_no text)` returning one row per (member, year):
  person name, fee type, year, amount, paid_amount, paid boolean, and an `O`/`T` code. It returns rows only when
  `p_house_no in (select my_house_nos())` or `is_admin()`, otherwise zero rows. Revoked from public and anon,
  granted to authenticated.
- New function `can_view_house_fees(p_house_no text) returns boolean` (true for admins and members of that house),
  used by the web app to decide whether to show the tab bar at all, so a house with no charges still shows the tab
  with an empty state to its own residents. Same grants as above. `household_detail` is left unchanged.
- `rls-smoke.sql` gains tests: a resident of house A gets rows for A, nothing for B; an unauthenticated and an
  anon caller get nothing; no table privilege is added for anon.

### Web
- `HouseholdDetail.tsx` gets a tab bar (Family, RWA subscription) only when the viewer may see fees. The active tab
  is a `?tab=` search param so refresh and back work. Keyboard and screen-reader semantics: `role="tablist"`.
- New hook `useHouseholdFees(houseNo)` mirroring `useHouseholdDetail` (loading, error, retry, no persistence; the
  existing `no-persistence.test.ts` rules apply and fee data must never be cached by the service worker).
- Subscription tab layout: per person a card with year rows; unpaid rows show the amount and a "Pay" button that
  opens the QR for that line; a top line with the total outstanding. Residents see amounts for their own house only.
- QR: one small MIT library (e.g. `qrcode`) generating an SVG client-side. The UPI id and payee name come from
  `VITE_UPI_ID` and `VITE_UPI_PAYEE` (public by nature; set in `.env.local` and the Cloudflare Pages settings).
  Note format `RWA-<door>-<O|T>-<year>`; door numbers with `/` are sanitised. Amount is fixed in the URI.
  If `VITE_UPI_ID` is unset the tab shows the amounts but no QR, with a note to ask the committee.

### Errors and edge cases
- No charges for the house (vacant site, or non-member): the tab says "No subscription charges for this house".
- Offline: same message as the Family tab. QR needs no network once the data is loaded.
- Owner or tenant letter in the note: derived from the register's M Type at import: LM gives `O`, AM gives `T`.
  The code is stored on the charge row so it does not depend on later edits to the register.

## Calls made after the builder check (mine, to be checked)
- **Which years a member owes:** a charge is created only from the first year in which that member's row has any
  entry (receipt, `Paid`, `NP` or `Pending`) in any column from 2017-18, through 2026-27. Blank cells before that
  are "not charged". Blank cells after it count as unpaid. A new member therefore never shows old arrears.
- **Unmatched register rows:** reported to Vinay and skipped. No new `people` rows are created by the import.
- **Several sites per household:** `household_fees` and `can_view_house_fees` work on the single door passed in.
  The QR note uses that charge's own door number, which is the door the payment is for.
- **Receipts:** `receipt_no` is not unique (one receipt may cover several lines). Amount is always the rate.
- **`my_fee_status()`:** left untouched. `Home.tsx` (the older page) still calls it.
- **Order of work:** the migration (new enum value, columns, functions) is applied first and recorded. The import is a
  separate gitignored SQL file run afterwards, so the new enum value is never used in the migration's own transaction.

## Testing
- DB: the new `rls-smoke.sql` cases, run by `bash scripts/db-test.sh`.
- Import: `node --test` for the parser and mapping (receipt patterns, NP, blanks, FY to year), using a synthetic
  fixture under `scripts/fixtures/`, never the real workbook.
- Web: node tests for the UPI URI builder and the note format; manual check as admin and as a resident of another door.

## Left to the builder
- Exact UI styling of tabs and the QR modal (follow `index.css`).
- Library choice for QR, within MIT and small bundle size.
- Whether the import output is one SQL file or an admin-run script, as long as it is gitignored and reports mismatches.

## Payee details and rates (confirmed by Vinay, 2026-12-11)
- Payee: the RWA's PNB merchant UPI account, shown on its printed QR (photo supplied). The UPI id goes in
  `VITE_UPI_ID` and the payee name "NAGARABHAVI II STAGE 14TH BLOCK WELFARE ASSOCIATION" in `VITE_UPI_PAYEE`, set in
  `web/.env.local` and the Cloudflare Pages settings. The id is not written into committed files.
- Rates: Rs 500 for every year up to 2025-26, Rs 1000 for 2026-27.
- Risk to test before rollout: this is a merchant (business) UPI id. Some UPI apps are stricter with pre-filled
  amount and note links for merchant ids than for personal ones. Before residents see the tab, make a real Rs 1
  payment from at least two UPI apps through a generated link and confirm the amount and note arrive in the bank
  statement CSV. If a link is refused, fall back to showing the plain id plus the exact note to type.

## Open items (not blocking the design)
- Treasurer UI for recording payments (next feature).
