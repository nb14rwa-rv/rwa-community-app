# Directory merge, neighbour pay colours and filter sheet Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Merge Households into the Directory, show every resident a paid/unpaid/grey colour per neighbouring door, and replace the road selects and blood chips with one multi-select filter bottom sheet.

**Architecture:** One new SECURITY DEFINER function `door_status()` feeds colours and roads to residents; admins keep `household_cards()`. A pure filter module (`web/src/lib/directoryFilter.ts`) holds all filtering logic, tested with node:test; the Directory page and a new `FilterSheet` component (built on the existing `BottomSheet`) render it. Nav and routes change so admins get Dashboard, RWA, Directory, Admin.

**Tech Stack:** React + Vite + TypeScript, Supabase Postgres (plpgsql/sql functions), node:test, psql RLS tests via `bash scripts/db-test.sh`.

**Spec:** `docs/superpowers/specs/2026-12-18-directory-merge-design.md`

## Global Constraints

- Zero budget, free tiers only; no new dependencies.
- Anything callable by residents goes through a SECURITY DEFINER function with `revoke execute ... from public, anon` then `grant execute ... to authenticated`; never grant anything to `anon`.
- `door_status()` returns only `house_no, main_road, cross_road, sub_status`: no names, no amounts.
- Gender and age filters, and the Subscription filter, are admin-only. Residents never see them.
- Theme forbids border radius above 12px; honour the existing contrast tests.
- Migration filename uses the version Supabase records when applied; apply in filename order.
- Commit messages end with the two attribution lines from the session reminder.

## Review Focus

- A door with an owner who paid and a tenant who has not: colour is red (unpaid), never green.
- A door with no charge (vacant) or no row in `door_status()`: grey, never green.
- Resident with a filter active that matches nobody: shows "No match" and the Clear filters chip, not an empty page.
- Admin door with no people on the roll: still listed ("No name listed"), still opens the door page.
- Road names that differ only by case/spacing in the data: one chip each as stored (no normalising), selecting one does not hide the other group's chips.
- Back button after opening an admin door page returns to the Directory People tab, not Services.

---

### Task 1: `door_status()` migration and DB tests

**Files:**
- Create: `supabase/migrations/20261218100000_door_status.sql` (rename to the version Supabase records after applying)
- Modify: `supabase/tests/rls-admin.sql` (near the `household_cards` section, ~line 936), `supabase/tests/rls-smoke.sql` (grant check line if functions are listed)

**Interfaces:**
- Produces: SQL `door_status() returns table (house_no text, main_road text, cross_road text, sub_status text)`; `sub_status` is `'paid' | 'unpaid' | 'none'`, computed by the exact subquery in `20261215064637_household_cards_sub_status.sql`. Rows only when `is_verified_resident() or is_admin()`; one row per `houses` row ordered by `house_no`.

- [ ] **Step 1: Write failing tests in `rls-admin.sql`**: `denied(select * from door_status(), '42501')` as anon; outsider (V3) gets 0 rows; resident (V2) gets `houses_total` rows and `(select count(*) from door_status() where sub_status not in ('paid','unpaid','none')) = 0`; a door whose owner paid and tenant did not is `unpaid` (reuse the HP fixtures; add one if none has mixed payers); a door with no charges is `none`; admin gets the same rows. Also assert the function's result columns are exactly the four names via `pg_get_function_result('door_status()'::regprocedure)`.
- [ ] **Step 2: Run** `bash scripts/db-test.sh` — Expected: FAIL, `function door_status() does not exist`.
- [ ] **Step 3: Implement `door_status()`** in the new migration as a `language sql stable security definer set search_path = public` function, copying the `sub_status` subquery from `household_cards()` unchanged; then `revoke execute on function door_status() from public, anon; grant execute on function door_status() to authenticated;`.
- [ ] **Step 4: Run** `bash scripts/db-test.sh` — Expected: all RLS tests PASS.
- [ ] **Step 5: Apply the migration** to Supabase project `kdkdwvyqowxfpwpqpwxi` with `mcp__supabase__apply_migration` (project_id passed explicitly), read the recorded version from `list_migrations`, rename the file to that version, run `get_advisors` (security) and confirm nothing new.
- [ ] **Step 6: Commit** `supabase/migrations/*door_status.sql supabase/tests/`.

### Task 2: Filter logic

**Files:**
- Create: `web/src/lib/directoryFilter.ts`, `web/src/lib/directoryFilter.test.ts`

**Interfaces:**
- Produces:
  - `type DirPerson = { house_no: string; full_name: string; phone: string | null; claimed: boolean; occupation: string | null; blood_group: string | null; age?: number | null; gender?: string | null }`
  - `type DoorInfo = { house_no: string; main_road: string | null; cross_road: string | null; sub_status: 'paid' | 'unpaid' | 'none' }`
  - `type Filters = { roads: string[]; blood: string[]; professions: string[]; status: ('paid'|'unpaid'|'none')[]; gender: string[]; ageBands: AgeBand[] }`; `type AgeBand = 'u18' | '18-39' | '40-59' | '60+'`
  - `const EMPTY_FILTERS: Filters`
  - `activeGroups(f: Filters): number`
  - `ageBand(age: number | null | undefined): AgeBand | null`
  - `applyFilters(people: DirPerson[], doors: Map<string, DoorInfo>, f: Filters, query: string): DirPerson[]` — within a group OR, across groups AND; `roads` matches a door's `main_road` or `cross_road`; an empty group imposes nothing; query keeps the current rule (door, name or occupation, case-insensitive); a person with unknown age/gender never matches an active age/gender group; door key is `house_no.trim().toLowerCase()`.
  - `filterOptions(people: DirPerson[], doors: DoorInfo[]): { roads: string[]; blood: string[]; professions: string[] }` — distinct, roads sorted naturally, blood in `BLOOD_GROUPS` order, professions case-insensitively de-duplicated keeping the first spelling.

- [ ] **Step 1: Write failing tests** named `or within a group`, `and across groups`, `roads match main or cross`, `empty filters change nothing`, `unknown age never matches an age band`, `age band edges 17 18 39 40 59 60`, `profession de-dupes by case`, `activeGroups counts non-empty groups`, `status filter uses the door colour`.
- [ ] **Step 2: Run** `cd web && node --test src/lib/directoryFilter.test.ts` — Expected: FAIL (module missing).
- [ ] **Step 3: Implement** the module above. `filterDirectory` in `profileUtils.ts` stays until Task 4 removes its last caller.
- [ ] **Step 4: Run** the same command — Expected: PASS.
- [ ] **Step 5: Commit.**

### Task 3: Nav and routes

**Files:**
- Modify: `web/src/lib/nav.ts`, `web/src/lib/nav.test.ts`, `web/src/App.tsx`
- Delete: `web/src/pages/Households.tsx` (move any still-needed CSS; keep `useHouseholds.ts`/`households.ts` which the admin Directory reuses)

**Interfaces:**
- Consumes: nothing new.
- Produces: `navItems({verified, isAdmin})` returns, for any admin (verified or not), exactly `Dashboard (/dashboard), RWA (/rwa), Directory (/directory, match includes '/door'), Admin (/admin)` in that order; residents unchanged (`Home, Directory, RWA`). Route `/home` (verified admins only) renders `Home`; `/` for admins navigates to `/dashboard`; `/households` navigates to `/directory?tab=people`.

- [ ] **Step 1: Update `nav.test.ts`**: the admin cases (verified or not) expect `['Dashboard', 'RWA', 'Directory', 'Admin']`; add `isActive` test: for an admin, Directory is active at `/door` and not at `/dashboard`; resident unchanged.
- [ ] **Step 2: Run** `cd web && npm test` — Expected: FAIL on the admin nav tests.
- [ ] **Step 3: Implement** `nav.ts` and the `App.tsx` routes above; remove the `wide` special case for `/households` only if no other page used it (check `index.css` for `main.wide`).
- [ ] **Step 4: Run** `cd web && npm test && npm run build` — Expected: PASS, build succeeds.
- [ ] **Step 5: Commit.**

### Task 4: Directory page with colours and filter sheet

**Files:**
- Create: `web/src/components/FilterSheet.tsx`, `web/src/lib/useDoorStatus.ts`, `web/src/pages/directory.css`
- Modify: `web/src/pages/Directory.tsx`, `web/src/lib/profileUtils.ts` (remove `filterDirectory` and its tests if unused), `web/src/index.css`

**Interfaces:**
- Consumes: Task 1 `door_status()`; Task 2 `applyFilters`, `filterOptions`, `EMPTY_FILTERS`, `activeGroups`, `DirPerson`, `DoorInfo`, `Filters`.
- Produces:
  - `useDoorStatus(isAdmin: boolean): { doors: Map<string, DoorInfo>; status: 'loading'|'ready'|'error'; retry(): void }` — residents call `rpc('door_status')`; admins call `rpc('household_cards')` and map `house_no/main_road/cross_road/sub_status`.
  - `FilterSheet({ open, onClose, options, value, onApply, isAdmin }: { open: boolean; onClose(): void; options: { roads: string[]; blood: string[]; professions: string[] }; value: Filters; onApply(f: Filters): void; isAdmin: boolean })` — draft state inside, chip groups with `aria-pressed`, **Clear** resets the draft to `EMPTY_FILTERS`, **Apply** calls `onApply(draft)` then `onClose()`. Admin-only groups (Subscription, Gender, Age) render only when `isAdmin`. Built on `BottomSheet`.
- People tab behaviour:
  - Search box unchanged; a **Filter** button beside it shows `activeGroups` count; when filters are active a "Clear filters" chip sits beside the result count.
  - Each door row's tile gets `tile-paid`/`tile-unpaid` (grey default for `none`), an icon (`check` for paid, `circle` for unpaid, none for grey) and `aria-label` from `doorLabel()` in `lib/subBadge.ts`.
  - Admin: list is every door in `doors` (members from the roll, "No name listed" when empty), the whole row is a `Link` to `/door?no=<door>`; resident rows are not links. Unclaimed tag and roll-count line stay admin-only.
  - Admin default tab is People; residents keep Services as default. (`/directory?tab=people` always wins.)

- [ ] **Step 1: Test first** — add to `directoryFilter.test.ts` a test that `applyFilters` with `roads: ['Main A']` keeps a person whose door's `cross_road` is `Main A` only if that value matches (guards the road-group semantics used by the sheet). Run `cd web && npm test` — Expected: PASS (logic already built in Task 2) or fix Task 2.
- [ ] **Step 2: Implement `useDoorStatus.ts`** and `FilterSheet.tsx` per the interfaces; styles in `directory.css` reusing `.chip`/`.chip.on` classes.
- [ ] **Step 3: Rewrite the People tab in `Directory.tsx`** to the behaviour above, keeping `load()` for the people rows and `groupByHouse` for members.
- [ ] **Step 4: Run** `cd web && npm run lint && npm test && npm run build` — Expected: all pass.
- [ ] **Step 5: Browser check** (Chrome tools, local `npm run dev`, mobile width): a resident sees coloured tiles, no links, a sheet with Road / Blood group / Profession only; an admin sees Subscription, Gender, Age too, rows open the door page, and Back returns to People. Report anything that could not be seen (no live data on a local run is not a pass).
- [ ] **Step 6: Commit.**

### Task 5: Dashboard additions

**Files:**
- Modify: `web/src/pages/Dashboard.tsx`, `web/src/App.tsx` (pass `me`)

**Interfaces:**
- Produces: `<Dashboard verified={boolean} />`; at the top it renders `<ClaimsAlert isAdmin />` (moved from the deleted Households page) and, when `verified`, a card "Your dues" linking to `/home`.

- [ ] **Step 1: Implement** the two additions; pass `verified={verified}` from `App.tsx`.
- [ ] **Step 2: Run** `cd web && npm run lint && npm test && npm run build` — Expected: pass.
- [ ] **Step 3: Browser check** as an admin: claims alert appears when a claim is pending; "Your dues" card only for a verified admin and opens Home.
- [ ] **Step 4: Commit.**

### Task 6: Docs, memory, final checks

**Files:**
- Modify: `CLAUDE.md` (decisions: supersede the subscription-badge line and the Resident Directory line; add Directory merge line pointing at the spec; remove Households mentions), `docs/superpowers/specs/2026-12-18-directory-merge-design.md` if anything changed
- Modify: memory file `project-state-2026-12-18.md` (pending list)

- [ ] **Step 1: Update `CLAUDE.md`** decision lines and the nav description.
- [ ] **Step 2: Run** `bash scripts/db-test.sh`, `cd web && npm run lint && npm test && npm run build`, `node scripts/deploy.mjs --check` — Expected: all pass.
- [ ] **Step 3: Commit, push** `feat/directory-merge`. Do not merge or deploy: Vinay decides (see memory: PR creation fails for this gh login).
