# Resident home: subscription due first, other doors hidden

Date: 2026-12-17. Status: approved by Vinay in conversation.

## Intent
A resident who signs in should land on what they owe, not on a list of every household. Neighbours' payment status is not their business. This supersedes the 2026-12-15 subscription-badges rule ("every signed-in resident sees a green or red badge per door"): from now on only admins see other doors' status.

## Goals
- `/` for a verified resident is their own home: a due card per door they belong to (amount due, UPI QR, note such as `RWA-91A-O-2026`), then notices, then the household's people. The profile-gap prompts stay in the Family tab; Home links to it per door.
- Residents cannot see other doors' subscription status, by any route (UI or direct RPC/table call).
- Admins keep the Households list and `/door` for any door, and also get Home for their own door if they have one.

## Non-goals / anti-goals
- No change to the public door lookup, Directory (Services and People tabs), invites, or who counts as verified.
- No new data shown to residents. A resident must never be able to read another door's names, heads, roads or status through a path this change forgot.
- Not asking for a door number at sign-up: the invite already ties an account to one person and that person's door (`redeem_invite`, `my_house_nos()`).

## Design
- **Nav (resident):** Home (`/`), Directory. **Nav (admin):** Home if they have a door, Households (`/households`), Directory, Dashboard, Admin. Residents' `/me` redirects to `/`; the Households list moves to `/households`, admin-only.
- **Home:** merges today's `Home.tsx` (notices, household members, fees) with the subscription card from `SubscriptionTab`, due first. One section per door in `me.houses`. Account with no door (admin not on the roll): lands on Households.
- **Server:** `household_cards()` returns rows only to admins (non-admins get no rows, so `sub_status`, heads and roads are not readable). A `door`-detail read for a door not in `my_house_nos()` returns nothing for non-admins. `household_fees` / `can_view_house_fees` already enforce this.
- **Client:** `/door?no=X` for a non-admin and X not in `me.houses` redirects to `/`. Own-door `/door` keeps working (the Family tab and add-member flows).
- **Docs:** CLAUDE.md "Subscription badges" line rewritten to point at this spec; add RLS/function tests to `supabase/tests/rls-smoke.sql` proving a resident gets nothing from `household_cards()` and nothing for another door.

## Approaches considered
1. **Hide in the UI only.** Cheapest, but `household_cards()` stays callable, so statuses leak. Rejected.
2. **Restrict the server functions and rebuild the landing (chosen).** One migration plus a page rework; closes the leak.
3. **Keep the neighbour list but drop badges.** Keeps door browsing by road, but Directory already covers finding people and the user chose to hide other households. Not chosen.

## Constraints
Free tiers only; migration filename uses the version Supabase records; apply and test through `bash scripts/db-test.sh`.

## Left to the builder / open items for the plan
- Settled during planning: a person has one `house_no`, and `my_house_nos()` already returns every site sharing the household, so `me.houses` is the list of doors (one card each).
- Wording and layout of the due card; reuse `SubscriptionTab` pieces rather than rewriting them.
- Deploy only after the year's payments are entered (existing rule).
