# Reminders page: a work list with filters and a log

Date: 2026-12-21. Status: approved by Vinay in conversation ("Yes", after the proposal below).

## Intent
Reminders sit inside the Dashboard's Collections tab: a ranking of overdue doors (2021-22 to 2024-25) with a Send button each and a "last reminded" label. The log (`reminder_log`) holds only kind, door, who and when, and the app loads only the latest entry per door. An admin cannot filter ("who has not been reminded in 30 days"), cannot see history, and cannot tell whether anyone paid after a reminder.

## Decisions
- A `/reminders` page for admins, opened from a card on the Dashboard and a link on the Admin page. No fifth bottom tab.
- The "Longest overdue doors" card and the group reminder card move from the Dashboard to this page; the Dashboard keeps the collections-by-year chart and gets one "Reminders" card (doors to chase, never reminded).
- Two views: **To chase** (work list) and **Log**.
- Work list: overdue doors ranked by amount owed (then years owed). Filters in one bottom sheet with Apply/Clear, same style as the Directory: road (main and cross), years owed (1, 2, 3 or more), amount owed (Rs 1,000+, 2,500+, 5,000+), reminder status (never reminded, not reminded in 14 days, not reminded in 30 days, reminded 2+ times and still unpaid, paid something since the last reminder). Count of matching doors shown.
- Each row: door, head, amount, years owed, times reminded and last reminded, "paid Rs X since the last reminder" when true, and the existing Send reminder button (confirm if reminded within 7 days).
- Log: newest first: date and time, door, head, who tapped, door or group, and "paid since" (net payments on that door's subscription charges dated on or after the reminder, so far). Group reminders appear too.
- Wording: the log and status say "Opened WhatsApp", never "Sent" or "Delivered", because the app records a tap, not delivery.
- Staleness: the page shows the "Payments recorded up to ..." banner. When payments are stale (over 30 days, as on the Dashboard) the Send buttons are disabled with a note, so nobody is chased for money already paid but not yet entered.

## Non-goals
No scheduling or automatic sending, no delivery tracking, no new reminder channels, no changes to the `reminder_log` table, no reminder content changes, no changes for residents.

## Design
- DB (one migration, admin-only, `is_admin()` guarded, execute only to `authenticated`):
  - `reminder_worklist(p_from_year int, p_to_year int)`: per overdue door: `house_no, main_road, cross_road, head_name, owed_years int[], owed_rupees int, times int, last_sent_at timestamptz, paid_since_rupees int`. Overdue means what `dashboard_overdue_doors` means. `paid_since_rupees` is net payments (reversals are negative rows) on the door's overdue charges with `paid_on` on or after the last reminder's date, never below 0; 0 when never reminded.
  - `reminder_log_entries(p_limit int)`: `id, kind, house_no, head_name, sent_at, sent_by_name, paid_since_rupees` newest first, capped at 500.
  - `dashboard_overdue_doors` and `reminders_last` stay (nothing else breaks).
- Web: `lib/reminders.ts` gains `ReminderFilters`, `applyReminderFilters`, `EMPTY_REMINDER_FILTERS`, `activeReminderGroups` (unit tested); `pages/RemindersPage.tsx` (tabs, list, log), `pages/ReminderFilterSheet.tsx`; `SendReminder` is exported from `CollectionsTab.tsx` and gets a `disabledReason` prop; the Dashboard gets a link card; `/reminders` route in `App.tsx`; link on `Admin.tsx`.
- Tests: `web/src/lib/reminders.test.ts` for the filters; `rls-admin.sql` for both functions (rows, paid-since net of a reversal, resident and anon get nothing); `rls-smoke.sql` for anon execute.

## Approaches considered
1. Keep reminders on the Dashboard and add a filter chip row. Smallest, but the Dashboard is already long and there is no room for a log.
2. A separate page with a work list and a log (chosen).
3. Add a delivery or outcome column that admins fill in by hand. More tracking effort per reminder for little extra value; "paid since" is derived instead.
