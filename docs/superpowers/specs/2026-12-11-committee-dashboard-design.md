# Committee dashboard (design)

Date: 2026-12-11. Status: approach approved by Vinay ("proceed"); this doc is the short design for round 1.

## Intent
Admins and committee members get a Dashboard page with charts so they can see the state of the RWA and chase unpaid dues. Residents never see it. Zero budget, free tiers, no new paid services.

## Goals
- Overview tab: membership split (LM / tenants), door status (occupied / vacant / unknown), headline numbers.
- Collections tab: paid vs unpaid per year (2021-22 to 2026-27) as stacked bars, a "data up to <date>" label, and the list of doors that have owed longest, with a button that drafts the WhatsApp reminder text (Vinay sends it manually).
- Follow-up tab (round 2): doors grouped by how far behind, with a status and note per door.

## Non-goals
- No per-resident amounts or names on charts. The overdue list shows door numbers and years owed only (names only if the committee asks later).
- No age/gender charts, no automatic sending, no payment recording (separate feature).

## Constraints and rulings (my calls, flagged)
1. **Access:** a new admin-only gate. Every dashboard function is SECURITY DEFINER, revoked from public and anon, granted to authenticated, and returns zero rows or nulls unless `is_admin()`. `is_admin()` accepts any approved, in-term committee role except `auditor`. Auditors therefore do not see the dashboard in round 1. If wrong: add `or is_auditor()` to one helper.
2. **Aggregates in the database:** the browser receives counts, not resident rows (except the overdue door list).
3. **Stale data:** the register stops at 30 Nov 2025. Every chart shows "Payments recorded up to <fees_recorded_until()>". "Owed years" and the overdue list count only 2021 to 2024 (years the register covers); 2025 and 2026 are shown in the charts but excluded from overdue ranking, and the page says so. If wrong: widen the range in one function.
4. **A door counts as owing a year** if any active-member charge at that door for that year has no payment. Doors with no charges are "no member on file".
5. **Charts:** hand-written SVG and CSS, no chart library. Each chart has text labels and values (not colour alone).
6. **Route and nav:** `/dashboard`, admin only, linked from the admin nav. Not visible to residents.

## Approaches considered
- A. Collections only (treasurer view). Smallest, but leaves out the membership picture.
- B. Executive summary only. Looks good, nothing to act on.
- C. CRM board only. Needs new tables first.
- **Chosen:** one page, three tabs, built in slices: Overview + Collections first (read-only, no new tables), Follow-up second (new table with RLS, grant and tests). Chart library vs hand SVG: hand SVG chosen for bundle size and no dependency.

## Left to the builder
Exact SQL shapes, chart sizing, colours (reuse existing CSS variables), tab keyboard behaviour (match the subscription tab).

## Round 2 (not in this build)
`door_followups` table (house_no, status, note, by, at), RLS admin-only, grant, `rls-smoke.sql` line, board UI.
