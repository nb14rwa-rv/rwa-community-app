# Event budgets, donor insights and a redesigned Donations dashboard

Date: 2026-12-21. Status: decided with Vinay in conversation; awaiting written-spec approval before any code or migration.

## Intent
Event funds record actuals only (`2026-12-19-event-funds-design.md`). The committee also wants to plan an event before spending, see during and after it whether it is on track, learn from last year, and know who gave so the next event can ask the right people. The Dashboard's Donations card is one line today and shows none of this.

## Decisions (Vinay, 2026-12-21)
- **Budgets are admin-only.** Residents keep the totals-only `event_funds_summary()` view (collected, spent, balance). They never see a budget, target, variance or donor.
- **Reverses two earlier lines**, to be edited in CLAUDE.md when this ships: "Actuals only, no target" (event funds) and "no donor list" (donations). Both now apply to residents and the public only. Admins already read donor names in the ledger, so the donor panel adds no new exposure.
- **Variables** are named numbers on an event (attendees, plates, performers). A budget line's quantity is a number or points at one variable; changing the variable changes every line that uses it. Amount = quantity x unit cost. No other formulas.
- One fundraising **target** per event.
- Dashboard Donations section: max two cards per row, little wording, one figure per card.

## Non-goals
- No budget or target visible to residents. No approval workflow for budgets.
- No formulas beyond quantity x unit cost, no per-line currency or tax.
- No online donate page, no 80G, no leaderboard shown to residents, no pressure messaging.
- Fees, subscription badges and dues are untouched.

## Anti-goals
- A donor view that is used to shame households that did not give. "Never donated" is a count with a drill-down to doors, never a name list, and carries a note that tenants and others give in other ways.
- Budgets that look precise but are stale: a closed event's budget is frozen so the comparison stays honest.

## Design

### Data (one migration, applied only after approval)
- `events.fund_target int` (nullable, whole rupees, >= 0).
- `event_variables`: `id`, `event_id`, `name` (unique per event, trimmed, <= 40), `value numeric` (>= 0), `created_at`.
- `event_budget_lines`: `id`, `event_id`, `category` (same nine as `expenses.category`), `label` (<= 80), `qty numeric` (>= 0, used when `qty_variable_id` is null), `qty_variable_id` (nullable, references `event_variables`), `unit_cost int` (whole rupees, >= 0), `note`, `created_at`. Planned amount = round(effective qty x unit cost), effective qty = the variable's value when linked, else `qty`. A flat amount is qty 1.
- Both tables are **editable** (they are plans, not money records), unlike the append-only money tables. Every write goes through a `SECURITY DEFINER` function (`save_budget_line`, `delete_budget_line`, `save_event_variable`, `delete_event_variable`, `set_fund_target`, `copy_event_budget`) that requires `is_admin()`, refuses when `events.funds_closed_on` is set, and calls `log_action`. Deleting a variable that a line uses is refused.
- RLS on both, select for admins only, `grant select ... to authenticated` (no insert/update/delete grant), nothing to `anon`, a line each in `supabase/tests/rls-smoke.sql`.
- `copy_event_budget(from_event, to_event)` copies variables and lines, replacing the target's existing budget, only while the target is open and its budget empty or the admin confirmed.

### Read functions (admin-only, counts and amounts, `security definer`, `is_admin()` guard)
- `event_budget(p_event_id)`: lines with planned amount, actual spent per category, variance, plus the target.
- `event_fund_overview()`: one row per event with funds activity: collected, spent, balance, target, budget total, donors, average gift, cash share, open reimbursements (count and amount), cash in hand, closed.
- `donor_insights(p_event_id)` (null = whole financial year): returns aggregates: new vs repeat donors, lapsed count, gift-size bands, resident vs outside, owner vs tenant.
- `donor_list(p_kind, p_event_id)` (`top`, `lapsed`): donor, door, last gift date, total, events given to. Donor identity is `person_id` when set; otherwise the exact trimmed, case-folded `donor_name`, marked "possible match" in the UI.
- `never_donated_doors()`: door numbers only (non-vacant, no net donation in any event or general).

### Dashboard (Donations section, replaces the one-line card)
- Per event, two cards per row: **Collected vs target** (progress bar), **Spent vs budget** (bar; amber at 90%, red over), **Balance** (collected minus spent, with projected = collected minus budget), **Needs attention** (cash not deposited, reimbursements pending, spend over budget).
- A planned-vs-actual bar chart by category; an events comparison (collected vs spent per event).
- **Donors** panel: new / repeat / lapsed counts, top 10 bar, gift-size bands; tapping lapsed or top opens the list with a WhatsApp draft (generic text, never another donor's data).
- Budget editor lives on the RWA tab's admin event funds area: variables first, then lines, a target field, and "Copy from another event".
- Colours: women/men style pair is not reused; planned = theme blue, actual = aurora teal, over-budget = `--bad`, validated with `validate_palette.js`.

## Approaches considered
1. **Budget as free-form spreadsheet rows** (label, amount). Simple but no variables, so changing attendance means editing every line. Rejected.
2. **Quantity x unit cost with named variables on the event** (chosen). Small model, covers "150 attendees x Rs 120", copies cleanly to the next event.
3. **A formula engine.** Flexible but hard to validate and to explain to other admins; overbuilt for one event a year. Rejected.

## Left to the builder
Exact card visuals within the two-per-row rule; whether `event_fund_overview()` reuses `fund_collected`/`fund_spent`; index choices. Tests: `web/src/lib/*.test.ts` for budget arithmetic and variance bands, `rls-smoke.sql` and `rls-admin.sql` for the new tables and a proof the read functions return nothing to non-admins.
