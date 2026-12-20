# Subscription by road (admin charts)

Decided 2026-12-20. Size: small-to-medium (one database function, one Dashboard view).

## Intent
The committee chases the yearly subscription door by door. A per-road view shows which main and cross roads are behind, so volunteers can be sent to the right lanes and reminders drafted for them. Aim: the first thing an admin sees is the road with the most doors still to pay.

## Goals
- Admin-only "By road" view on the Dashboard: one bar chart for main roads and one for cross roads. Each bar splits the road's charged doors into paid and not paid, with the rupees collected and still due beside it.
- A visible "No road on file" bar so data gaps show up (192 of 563 doors today have no road; 135 have a main road, 242 a cross road, only 6 have both).
- Financial-year filter, defaulting to the current year.
- Tapping a road lists its doors with their status; each opens the existing door page.

## Non-goals
- No donation or event breakdown by road this round (only 2 donations exist; revisit once there is history).
- No residents' view, no public view, no names or per-person amounts in any chart.
- No chart library, no new dependency.

## Anti-goals
- Anything that lets a resident work out a neighbour's payment status or amount from road totals. The view is admin-only, and the function refuses non-admins.
- Misleading totals: vacant sites are never counted, reversals are netted, and a door on both a main and a cross road appears in both charts (stated on screen), never doubled in a grand total.

## Constraints
- Zero budget, free tiers. Hand-drawn SVG like `DonutChart.tsx`.
- A door counts as paid only when every charged payer on it has paid, the same rule as `door_status()`. The chart must agree with the Directory colours.
- New function follows the repo rules: `SECURITY DEFINER`, `is_admin()` check, revoke from `public, anon`, grant to `authenticated`, tests in `supabase/tests/rls-admin.sql`.

## Approaches considered
1. **One admin-only SQL function that aggregates on the server (chosen).** Returns one row per road with counts and sums, reusing the door status and payment logic already in the database. Small payload, one source of truth for "paid".
2. Fetch every door's status client-side and aggregate in the browser. Rejected: moves 563 doors of detail to the browser and duplicates the paid rule in TypeScript, where it can drift from `door_status()`.
3. Add a chart library. Rejected: a dependency and bundle cost for two bar charts that SVG handles.

## Left to the builder
- Exact function name and column names, the financial-year parameter's shape, bar colours within the existing theme, and the layout of the door list.
