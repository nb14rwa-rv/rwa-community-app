# Funds tab: event list, then one event (admins)

## Why
The admin Funds tab was one long page. The budget editor sat above the daily work (expenses, entries), events hid in a dropdown, and a donation could not be added from it.

## Design
- **List** (`/rwa?tab=funds`): General funds pinned; open events with money (balance, donors, anything waiting); "Start funds for an event" for open events with none; closed events folded by financial year.
- **One event** (`&fund=<id|general>&view=money|budget|docs`): balance, collected, spent; a line only when something needs attention; views Money, Budget (not for general funds), Documents. Phone back returns to the list.
- **Money:** + Donation, + Expense, filters that have entries, the entries, and More (cash deposit, CSV, print, close or reopen).
- **Budget:** target and lines first; variables and copy under Advanced.
- **Donation form** (also the floating button): Cash / UPI / Bank buttons, "Received by" prefilled with the admin's name, event preselected, purpose and mobile under More. The floating button reads "Record money received".

## Approaches
- Three views per event (chosen, with a list in front): scales with many events; one extra tap.
- Same page reordered: smallest, but grows long again.
- Menu of big buttons per job: most guided, most taps and work.

## Non-goals
No search, cross-event reports or database changes. The resident Funds view is unchanged. The bank reference stays required.
