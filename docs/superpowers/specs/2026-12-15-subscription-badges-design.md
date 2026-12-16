# Subscription badges on the Households list (2026-12-15)

Supersedes the rule "Don't show unpaid status in the directory" and the line "residents see only paid or unpaid, never amounts".

## Intent
Superseded 2026-12-17 for residents by `2026-12-17-resident-home-design.md`: only admins see these badges now.

Every signed-in resident sees a green or red badge on each door in the Households list saying whether the yearly subscription for the current financial year is paid. The point is gentle visibility so people pay on time. The pending amount is never in the list: only the household itself (and admins) see amounts, through the existing `household_fees`.

## Goals
- A paid / unpaid / none marker on each card, readable without colour (tick and cross icons plus a visually hidden word).
- No amounts, no payer names, no payment dates in what the list function returns.

## Non-goals
- Membership (one-time) fee is not counted. Only `fee_type = 'subscription'`.
- No opt-out in this change (raised as a likely follow-up; the door lookup already has one).
- No change to the family's own fee view.

## Rules
- Year = `current_fy()` (April to March; today that is FY2026).
- A door is `paid` when it has at least one current-year subscription charge and every such charge is fully paid (sum of payments >= amount). It is `unpaid` when any is not. It is `none` when the door has no current-year subscription charge (vacant sites, non-members); `none` shows a neutral badge, never green.
- Which charges count follows `household_fees`: for non-admins and admins alike, the people with an active `rwa_memberships` row at that door.

## Approaches considered
1. **Add `sub_status text` to `household_cards()`** (chosen): one query, one place for the privacy rules, no new endpoint.
2. A separate `household_sub_status()` function the page joins in the browser: second round trip and a second public surface for no benefit.
3. Compute in the browser from `household_fees` per door: 370 calls and exposes amounts to the client. Rejected.

## Constraints
- Migration must also drop and recreate `household_cards()` (return type changes), keep its grants (authenticated only), and keep every existing privacy rule in it.
- `rls-smoke.sql` gets a test: a resident calling `household_cards()` gets only `paid`/`unpaid`/`none` and no amount column; anon gets nothing.

## Known risk (not yet answered by the user)
Only 134 doors have charges and 3 of 134 are paid for FY2026. If admins have not entered payments yet, red will mean "not recorded". Do not deploy the web change until the FY2026 payments are entered; the migration alone is safe because nothing shows until the page uses it.

## Left to the builder
Badge placement on the card and the exact icons, within the existing glass UI and icon set.
