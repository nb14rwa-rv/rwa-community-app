# Directory tab UX: step 1, group by household

Status: approved by Vinay ("proceed", 2026-12-16) as the first of four steps. Each step ships separately and gets a design-critic review before the next starts.

## Intent
The People tab is a flat roll: a household of four repeats the same door tile four times. Residents come to find a neighbour, so one card per door reads faster and scales better.

## Series (order agreed)
1. Group by household (this doc).
2. WhatsApp and call buttons on opted-in numbers; occupation and donor details as proper tags.
3. Filters and empty states: result count, a useful "no match", blood filter folded into a "Find" control.
4. Plain-language admin banner.

## Goals
- One card per door: door tile once, members listed beside it, same visual language as today (door tile, glass surface, tags).
- Search and the blood filter still work, matching on any member. A filtered card shows only the members that match, so "Blood B+" never reveals the rest of the household's details beyond what they already see.
- Result count line: "N houses" (people count when filtering).

## Non-goals
- No head-of-family marker. `directory()` does not return it, and exposing it to residents would widen what the directory shows (CLAUDE.md: name and door only, plus opt-ins). Revisit only if Vinay decides to.
- No database change, no new RPC, no new data shown.
- No pagination or virtual list (about 373 houses).

## Anti-goals
- Do not show anything a resident could not see before (age, gender, unclaimed people to non-admins).
- Do not slow search on a phone.

## Approaches considered
- **A. Group client-side from the existing flat rows (chosen).** Pure function `groupByHouse(rows)` in `profileUtils.ts`, unit-tested, no migration.
- B. New `directory_households()` RPC. More moving parts and a migration for no gain at this size.
- C. Keep flat rows, only hide repeated door tiles. Cheapest, but the household still isn't one visual unit and step 2's per-person buttons get cluttered.

## Design
- `groupByHouse(rows)` returns `{ house_no, members: Row[] }[]`, in the existing door order (`numeric` localeCompare), members by name.
- `filterDirectory` stays as is and runs first; grouping runs on the filtered rows.
- Card markup: `li.dir-row.surface` keeps the door tile; `.dir-body` becomes a list of members, each with name, optional phone, occupation, donor tag. Admin "not claimed" tag stays per member.
- Keys: `house_no` for cards (replaces index keys).
- Rise animation on the first 12 cards is kept; `motion-audit.test.ts` must still pass.

## Left to the builder
Spacing between members inside a card; whether a one-member card needs any change (it should look identical to today).

## Done when
Unit tests for `groupByHouse` pass, `npm test`, `npm run lint`, `npm run build` pass, and the tab is checked at phone width, then reviewed with the design-critic skill.
