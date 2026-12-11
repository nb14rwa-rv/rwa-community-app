# Home page: searchable household cards (mobile-first PWA)

Status: draft for approval, 2026-12-11. Size: small (one page, PWA polish, two read-only functions, no table).
Authentication and gating come later and are out of scope. Related: `2026-12-11-public-lookup-and-events-design.md`
(public one-door lookup, events feed) and `2026-12-10-people-data-and-linking-design.md` (data and linking).

## Intent and why

Most residents will open this on a phone or a tablet. The first thing they want is to find a household: type a name,
a door number or a phone number and see who lives there. The committee wants the same, plus faster ways to find
a record when they help someone. So the home page is a search bar over a list of household cards.

## Goals

- A search bar at the top, always reachable, over a list of cards. One card per door; households are never
  merged into one card, and no card ever lists family members (see the detail view).
- Tapping a card opens that door's detail view, where the family is shown (rules under Detail view).
- A card shows the door number, the head of family's name, and whichever of main road and cross road is on file.
  A missing piece is not shown at all (no "Unknown", no empty row).
- Search filters as you type, on the device, by name, door number, and phone number. Residents match only phones
  that people opted in to share; the committee matches any phone.
- Committee only: voter-ID search, exact match, done on the server (arrives with auth).
- Looks right and is comfortable on a 360 px phone and on a tablet, with no horizontal scroll.
- Installable as a PWA on Android and iOS, and loads its shell with no network.

## Non-goals

- Sign-in redesign and gating (separate, later). Until then the page sits behind today's Google sign-in and reads
  through today's row-level security; `anon` still has no access.
- Edit and linking screens. The read-only detail view is in scope; editing is not.
- Events feed and notices (v2; notices stay on WhatsApp).
- The public one-door lookup for signed-out visitors (its own spec).
- Confirming heads of family (committee task). Plan 1's seed only proposes heads, unconfirmed, from the registered
  member, a sole resident, or the roll's relation chain.

## Anti-goals (a failure even if it works)

- A voter ID in any payload, memory, cache or log of a browser.
- The household list still on the device after sign-out, or in the PWA's offline cache.
- Resident data in the JS bundle, in a repo file, or in any file the build can publish. Real data comes only from
  the database, through row-level security. No local JSON copy of the roll for the page to import.
- A card that shows a guessed or proposed head as if confirmed.
- The detail view showing age, gender, relatives or unshared phone numbers to anyone outside that household and the
  committee, or showing it to someone who is not signed in.
- A text field smaller than 16 px (iOS zooms the page) or a tap target under 44 px.

## Constraints

- Free tiers only. Existing stack: React 19, Vite 8, react-router, `vite-plugin-pwa`. No new runtime dependency.
- CLAUDE.md: any new table gets RLS, an explicit grant to `authenticated`, and a test. This page adds no table.
- Existing look (theme colour `#1f5f8b`) stays; visual redesign is a later spec.

## Approaches

1. **Load once, filter on the device.** After sign-in the app fetches the whole list (about 560 small rows) once and
   filters it as you type. Instant, almost no requests, and works on weak mobile data. Voter-ID search is the only
   server call. Weakness: the list sits in device memory, so it must never be persisted or cached.
2. **Ask the server on every few keystrokes.** The server enforces limits and nothing stays on the device. Slower on
   weak data, many more requests, and nothing works offline.
3. **Hybrid.** Residents load once; the committee also searches on the server. Option 1 already sends the
   committee's voter-ID search to the server, so this adds nothing.

Chosen by the maintainer: **1**.

## The design

### Layout

```
phone (<600px)            tablet (600-1000: 2 columns, >1000: 3)
┌──────────────────┐      ┌────────────────────────────────────┐
│ NB 14th Block RWA│      │ NB 14th Block RWA        [Sign in] │
│          [Sign in]      ├────────────────────────────────────┤
├──────────────────┤      │ [ Search name, door or phone…   ]  │
│[Search…        ] │      ├──────────────┬─────────────────────┤
├──────────────────┤      │ 91/1  Name   │ 92   Name           │
│ 91/1  Name       │      │ 4th Main     │ 2nd A Cross         │
│ 4th Main · 2nd A │      └──────────────┴─────────────────────┘
│ 92    Name       │
└──────────────────┘
```

The header and search bar stay at the top while the list scrolls. States: loading (skeleton cards), no match
("No match. Door numbers look like 91 or 13/1A."), and a load error with a Retry button.

### Data and search

- Two read-only functions feed the page: `household_cards()` returns the list, one row per door
  `{ house_no, main_road, cross_road, head_name, listed, names[], phones[] }`, and `household_detail(house_no)`
  returns one door's people when a card is opened. Both read from the live database. No sample data (maintainer's decision). Until the seed is loaded the page shows its empty state
  ("No households yet"). Tests build their fixtures inside the test files; nothing invented ships.
- The voter-ID OCR output is not a source for this page. It holds voter IDs only, and those never reach a browser.
  Names, doors and roads come from the roll workbook and site list, loaded by plan 1's seed.
- Dependency: roads (`houses.main_road`, `houses.cross_road`) and the head of family arrive with plan 1's
  migrations and seed. Before that, cards can show only door number and the people the database already has.
- Doors listed: those with a confirmed person or a registered member. The search also finds any other door by
  number and shows a card with just the door (and roads, if known).
- Order: natural by door (`13`, `13/1A`, `91`, `91/1`, `227/228`).
- Matching: case-insensitive; door match ignores spaces and treats `/` and `-` alike and is prefix-based; name
  matches any word; phone needs 4+ digits and matches the end or any part of a number.
- The list lives in memory only (React state). It is dropped on sign-out.

### Detail view (decided 2026-12-11)

Tapping a card shows that door's family. What is shown follows the existing privacy rules:

- Another signed-in resident: the confirmed members' names, plus a phone number only where that person chose to
  share it.
- The household's own members and the committee: full details (age, gender, relative, and every phone shared with
  the household).
- Not signed in: no detail view. The only public access is the one-door lookup (head's first name and surname
  initial), per the public-lookup spec.
- Members are ordered head first, then by age if the viewer may see it, otherwise by name.
- The detail data is fetched when a card is opened and dropped when it is closed, not loaded with the list.

### PWA

- Icons: PNG 192 and 512, plus a maskable 512, and an `apple-touch-icon` 180, generated from `favicon.svg`.
- The service worker precaches the built app shell only. No runtime caching of Supabase or any API response.
  Offline shows the shell with "Needs a connection to load the list."
- `viewport-fit=cover` and safe-area padding so the search bar clears notches.

## Calls I made (please check)

- No bottom tab bar yet. It would hold one tab. It arrives with the events feed in v2. Until then, header only.
- A proposed head (inferred from the roll) is not shown on a card until the committee confirms it, to match the
  "confirmed people only" directory rule. Plan 1's real seed run proposed 243 heads (135 registered member, 56
  sole resident, 52 roll relations); 319 houses get none (280 have nobody listed, 24 none found, 4 several
  candidates, 11 clash between rules).
- Every door that has a confirmed person or a registered member gets its own card (search finds any other door by
  number). A door with no confirmed head still gets a card: door number and road, no name.
- Natural door ordering, and matching phones by a 4-digit minimum.

## Left to the builder

- Icon artwork: a plain placeholder from the favicon is fine.
- Exact spacing, type scale and colours within the existing palette.
- File layout under `web/src`, and test setup (the repo has no web test runner yet).
