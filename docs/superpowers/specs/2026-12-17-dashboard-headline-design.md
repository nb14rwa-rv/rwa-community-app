# Dashboard headline and rupee collections (design)

Date: 2026-12-17. Status: approach approved by Vinay ("B plus the rupee columns"); this short design awaits approval. Builds on `2026-12-11-committee-dashboard-design.md`.

## Intent
An admin opening the Dashboard should see in one glance how much money is in, how much is owed, how fresh that number is, and what needs their action. Collections come first; resident adoption is secondary. Zero budget, no new services.

## Why (findings from live data, counts only, 2026-12-17)
- Door status is 480 unknown / 82 vacant / 1 occupied, so the door-status donut says nothing.
- 2021 to 2025 subscriptions: Rs 4.68L billed, Rs 1.95L collected (42%). The last recorded payment is 30 Nov 2025, so the 2026 bar (3 of 199 paid) reflects entry lag, not behaviour.
- Existing charts count charges, not rupees, and the fee doubled in 2026 (Rs 500 to Rs 1000), so a "% of charges" bar and a "% of rupees" bar disagree.
- 1 of 693 people has signed in; 4 invites issued, 1 redeemed; 4 people have a phone on file.

## Goals
1. A six-tile headline row served by one new function, so it loads and fails as a unit.
2. Rupee billed/collected per year on the Collections tab.
3. A staleness warning so a stale number never looks like bad news.
4. A "Needs you" count of things waiting on an admin.

## Non-goals / anti-goals
- No per-resident or per-door amounts on the dashboard (the overdue list stays door numbers and years only).
- No automatic sending, no payment entry here, no trend history beyond what the tables already hold.
- Anti-goal: a red or green headline that is really just "payments not entered yet".

## Design

### New function `dashboard_headline()`
SECURITY DEFINER, `search_path = public`, returns one row, zero rows unless `is_admin()`. Revoke from `public, anon`, grant execute to `authenticated` (same pattern as the other dashboard functions). Columns:

| Column | Meaning |
|---|---|
| `fy_year` | Current financial year (April to March; 2026 means 2026-27) |
| `fy_billed`, `fy_collected` | Rupees, current FY subscription charges (active members only, same filter as `dashboard_collections`) |
| `outstanding_rupees`, `outstanding_doors` | Unpaid rupees and distinct doors across FY 2021 to the year before `fy_year`, using the register-covered range |
| `last_payment_on`, `days_stale` | `max(paid_on)` over payments and days since then |
| `doors_nonvacant`, `doors_with_member` | Non-vacant doors, and those with an active rwa_membership |
| `people_total`, `people_signed_in`, `signups_7d` | People rows, those with `user_id`, and `auth.users` created in the last 7 days |
| `doors_with_head`, `needs_you` | Doors with a confirmed head, and the sum of the three items below |
| `pending_listings`, `pending_claims`, `stale_invites` | Listings with status pending; house_claims pending; invites unredeemed, unrevoked and past `expires_at` |

Collected sums `payments.amount` through the charge, exactly as `dashboard_collections()` does today, so reversals net out the same way.

### Collections function change
`dashboard_collections()` gains `billed_rupees` and `collected_rupees` per year. This changes its return type, so the migration drops and recreates it (the only caller is `useDashboard`).

### UI
- Six tiles at the top of the Overview tab, in this order: Collected this FY, Outstanding, Doors with a member on file, Signed in, Doors with a confirmed head, Needs you. Each tile has a one-line caption saying what it means.
- Staleness rule: if `days_stale > 30`, the Collected tile shows "Not entered since <date>" in amber instead of a percentage, and the existing "Payments recorded up to" line gets the same amber treatment.
- Overview keeps the membership donut. The door-status donut is removed (restore it when status data is filled in).
- Collections tab: per-year bars switch from charge counts to rupees (paid vs unpaid), with the count as secondary text. 2026 is labelled "billed, entry pending" while stale. Overdue list unchanged.
- Hand-written SVG/CSS, no chart library, text labels beside every value (existing rule).

### Tests
- `rls-smoke.sql`: `dashboard_headline()` and the changed `dashboard_collections()` return nothing for anon and for a non-admin authenticated user.
- `rls-admin.sql`: as an admin, headline figures equal a hand-computed fixture (billed, collected, reversal netting, stale invite, pending listing).
- `web/src/lib/dashboard.test.ts`: staleness rule, percent and rupee formatting (Indian digit grouping).

## Approaches considered
- A. Extend the existing functions only: smallest, but the headline loads in pieces and can show a rosy number beside a stale date.
- **B (chosen): one atomic headline function plus rupee columns on collections.**
- C. Compute in the browser from raw rows: rejected, it sends charge and payment rows to the client.

## My calls (flagged for your check)
1. Aggregate rupees are shown to admins only, a narrowing of the old "no amounts" non-goal, which was about per-resident amounts.
2. The tile is "Doors with a member on file" (222 of 481), not "paying member": it measures registration coverage, not payment.
3. "Signed in" trend is new sign-ups in 7 days; there is no login timestamp to measure activity.
4. Stale threshold is 30 days, hard-coded in one place.
5. Auditors do not see the dashboard (unchanged from round 1).

## Left to the builder
Tile layout and captions, exact SQL, the Indian-grouping formatter, amber colour from existing CSS variables.

## Deploy note
Per the badges rule, do not deploy the web change until the year's payments are entered, or the Collected tile will show the stale warning to everyone who looks.
