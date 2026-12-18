# Directory merge, neighbour pay colours and filter sheet (2026-12-18)

Status: approved by Vinay in conversation 2026-12-18. Size: a project (one migration, nav, Directory rewrite).

## Intent
First real users asked to see paid/unpaid in the Directory. Vinay decided this is a **deliberate reversal** of the 12-15/12-17
badge privacy rule: neighbours' status is shown to every signed-in verified resident as a colour only, never an amount.
Admins no longer need a separate Households page: the Directory becomes the one place to find a door, and for an admin a
tap opens the existing door page (RWA subscription and Family tabs).

## Decisions
- **Resident colours.** New `door_status()` (security definer, authenticated only, verified resident or admin) returns
  `house_no, main_road, cross_road, sub_status` per door. No names, no amounts. A door is `paid` only when every charged
  payer on it has paid, `unpaid` if any has not, `none` (grey) for vacant, not charged or no data. Same rule as
  `household_cards().sub_status`. Residents' Directory rows take their door's colour; the row is not a link (residents
  cannot open a neighbour's door).
- **Colour is not the only signal.** The door tile carries a small icon (tick for paid, dot for unpaid, none for grey) and an
  accessible label ("Door 91, subscription paid").
- **Admin Directory (People tab).** Lists every door from `household_cards()` (so doors with no name still appear), members
  from the roll; the whole door row links to `/door?no=`. `/households` redirects to `/directory?tab=people`.
- **Filters.** The road selects and the blood chip row are replaced by one Filter button that opens a bottom sheet of
  multi-select chips with **Apply** and **Clear**. Within a group the choices are OR, across groups AND. Groups:
  Road (main and cross, as one group, OR), Blood group (opted-in donors), Profession (distinct opted-in occupations).
  Admin only: Subscription (paid / not paid / none), Gender, Age band (under 18, 18-39, 40-59, 60+).
  The button shows the count of active groups; a "Clear filters" chip sits beside the result count.
- **Why gender and age are admin-only.** Those values are visible only to the person, their household and admins.
  Letting residents filter on them would reveal them by narrowing the list. Residents never get a Subscription filter
  either: colours are visible, a defaulter list is not.
- **Admin tabs (4):** Dashboard, RWA, Directory, Admin. Residents keep Home, Directory, RWA. An admin who is also a
  resident gets a "Your dues" card at the top of the Dashboard linking to their Home at `/home`. `/` sends admins to
  `/dashboard`. The claims alert (moved off Households) shows at the top of the Dashboard.
- Search, Services tab and per-person phone/WhatsApp rules are unchanged.

## Non-goals
No amounts for neighbours, no paid/unpaid filter for residents, no new personal fields, no owner/tenant filter (later).

## Approaches considered
1. New `door_status()` function plus client-side filtering (chosen): smallest privacy surface, reuses existing queries,
   the roll is only ~1,000 rows.
2. Add `sub_status` to `directory()`: rejected, that function is per person and would repeat the status on each row and
   couple two contracts.
3. Server-side filtering: rejected, adds RPC surface and the data is small.

## Tests
`rls-smoke.sql`: anon cannot execute `door_status()`; an unverified user gets nothing; a verified resident gets exactly the
four columns, and no door lists a name or amount. Web unit tests for the filter logic and nav.
