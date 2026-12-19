# Date of birth Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the typed `people.age` with a stored date of birth so age stays correct on its own, and give admins a Dashboard gender/age breakdown and a Directory age-range filter.

**Architecture:** One migration adds `people.dob` and `people.dob_estimated`, backfills from the old age, drops `age`, and rewrites every function that read or took age to use `person_age(dob)`. Functions that returned `age` keep returning a computed `age` (so most UI keeps working) and gain `dob`/`dob_estimated` where a form needs them. A small pure `dob.ts` holds the web rules; one `DobField` component is shared by both member forms.

**Tech Stack:** Postgres/Supabase (plpgsql), React + Vite + TypeScript, node:test, `bash scripts/db-test.sh` (scratch Postgres in Docker).

**Spec:** `docs/superpowers/specs/2026-12-19-date-of-birth-design.md`

## Global Constraints

- Branch `feat/date-of-birth`. Do NOT apply the migration to the live Supabase project (`kdkdwvyqowxfpwpqpwxi`); Vinay reviews it first. Local scratch DB only.
- Backfill rule: `dob = 1 Jan of (2026 - age)`, `dob_estimated = true`; null age stays null. The reference year `2026` is a single default in `roll_age_to_dob`.
- Age is derived, never stored: `person_age(dob)`, using today's date in `Asia/Kolkata` (Supabase runs in UTC).
- Visibility of DOB = visibility of age today: the person, their household, admins. Never in the resident Directory or any public page.
- Blood-donor rules unchanged: unknown age counts as adult; known under 18 is never listed.
- New SQL functions: `revoke execute ... from public, anon`, then `grant execute ... to authenticated` (except `roll_age_to_dob`, which stays executable only by the owner). Tests go in `supabase/tests/rls-admin.sql`.
- Migration file name uses the version Supabase records on apply: use the timestamp style of existing files (`20261219HHMMSS_date_of_birth.sql`).
- Theme forbids border radius above 12px; reuse existing form/`card surface` classes, add no new colours.
- Commit messages end with the two attribution lines given for this session.

## Review Focus

- Born on 29 Feb: `ageFromDob` (TS) and `person_age` (SQL) must agree on 28 Feb and 1 Mar of a non-leap year (turns a year older on 1 Mar). Tests in Tasks 1 and 2.
- Re-saving an edit form without touching an estimated DOB must keep it estimated and unchanged (not silently become an exact 1 Jan). Tests in Tasks 1 and 2.
- Future dates and dates more than 130 years back are rejected by both the form helper and the database; year-only input outside `thisYear-130 .. thisYear` is rejected. Tasks 1 and 2.
- A listed blood donor whose DOB is corrected to under 18 drops out of `directory()` at once; one with no DOB stays listable. Task 2.
- Age-range filter: blank bound = open, `min > max` matches nobody and the sheet blocks Apply with a message, people with unknown age never match an active range. Task 5.

---

### Task 1: DOB helpers (`web/src/lib/dob.ts`)

**Files:**
- Create: `web/src/lib/dob.ts`, `web/src/lib/dob.test.ts`

**Interfaces:**
- Produces (all pure; `dob` is `'YYYY-MM-DD'`; `today` defaults to `new Date()`, read with local getters):
  - `ageFromDob(dob: string | null, today?: Date): number | null` completed years; a 29 Feb birthday counts as passed on 1 Mar in non-leap years.
  - `dobLabel(dob: string | null, estimated: boolean): string | null` → `"about 1984"` when estimated, `"12 Mar 1984"` otherwise, `null` for null.
  - `dobFromYear(year: string, today?: Date): string | null` → `"YYYY-01-01"` when `year` is 4 digits within `today.year-130 .. today.year`, else null.
  - `dobError(dob: string, today?: Date): string | null` → null if valid; else `'Enter a valid date.'`, `'Date of birth cannot be in the future.'` or `'Date of birth is too far back.'` (older than 130 years).
  - `type DobInput = { mode: 'date' | 'year'; date: string; year: string }`; `EMPTY_DOB: DobInput` (`mode 'date'`, blanks).
  - `initialDobInput(dob: string | null, estimated: boolean): DobInput` — estimated → `mode 'year'`, `year` = the dob's year; exact → `mode 'date'`, `date` = dob; null → `EMPTY_DOB`.
  - `dobFromInput(i: DobInput, today?: Date): { dob: string | null; estimated: boolean; error: string | null }` — blank field → `dob null, estimated false, error null`; year mode → `dobFromYear`, `estimated true`, error `'Enter a 4-digit year, not in the future.'` when invalid; date mode → `dobError`.

- [ ] **Step 1: Write failing tests** in `dob.test.ts` with a fixed `today = new Date(2026, 11, 19)`:
  - `ageFromDob('1986-12-19', today) === 40`, `('1986-12-20') === 39`, `(null) === null`.
  - Feb 29: `ageFromDob('2000-02-29', new Date(2027, 1, 28)) === 26` and `new Date(2027, 2, 1) === 27`; in leap year `new Date(2028, 1, 29) === 28`.
  - `dobLabel('1984-01-01', true) === 'about 1984'`, `dobLabel('1984-03-12', false) === '12 Mar 1984'`.
  - `dobFromYear('1984', today) === '1984-01-01'`; `'84'`, `'2027'`, `'1895'`, `'abcd'` → null; `'1896'` valid.
  - `dobError('2027-01-01', today)` future; `dobError('1895-12-18', today)` too far back; `dobError('1896-12-19', today) === null`; `dobError('2026-02-30', today)` is `'Enter a valid date.'`.
  - Round trip: `dobFromInput(initialDobInput('1984-01-01', true), today)` equals `{ dob: '1984-01-01', estimated: true, error: null }`; same for exact `'1984-03-12', false`.
  - `dobFromInput(EMPTY_DOB)` → null/false/null.
- [ ] **Step 2: Run** `cd web && npm test` — expect the new file to fail (module missing).
- [ ] **Step 3: Implement** `dob.ts` per the Interfaces block (parse `YYYY-MM-DD` by regex, validate with a `Date` round trip so `2026-02-30` fails; no `Date.parse` of the string, to avoid timezone shifts).
- [ ] **Step 4: Run** `cd web && npm test` — expect all pass.
- [ ] **Step 5: Commit** `feat: dob helpers (age from date of birth, year-only input)`.

### Task 2: Migration, member functions and DB tests

**Files:**
- Create: `supabase/migrations/20261219HHMMSS_date_of_birth.sql`
- Modify: `supabase/tests/rls-admin.sql`, `supabase/tests/rls-smoke.sql` only if it references `age` (it does not today; check)

**Interfaces:**
- Produces (SQL):
  - Columns `people.dob date`, `people.dob_estimated boolean not null default false`, check `dob is null or dob >= date '1890-01-01'`; same two columns on `household_change_requests`.
  - `roll_age_to_dob(p_age int, p_year int default 2026) returns date` (immutable; null in → null out; `make_date(p_year - p_age, 1, 1)`).
  - `person_age(p_dob date) returns int` (stable; years between `p_dob` and today in `Asia/Kolkata`; null → null).
  - `assert_valid_dob(p_dob date) returns void`: raises `'date of birth cannot be in the future'` / `'date of birth is too far back'`; null passes.
  - `add_household_member(p_house_no text, p_full_name text, p_dob date default null, p_dob_estimated boolean default false, p_gender text default null, p_relative_type text default null, p_relative_name text default null, p_phone text default null, p_rwa_role text default null) returns uuid`
  - `edit_household_member(p_person_id uuid, p_full_name text, p_dob date default null, p_dob_estimated boolean default false, p_gender text default null, p_relative_type text default null, p_relative_name text default null) returns void`
  - `request_household_change(p_house_no text, p_kind text, p_person_id uuid default null, p_full_name text default null, p_dob date default null, p_dob_estimated boolean default false, p_gender text default null, p_relative_type text default null, p_relative_name text default null, p_phone text default null) returns uuid`
  - `household_detail(p_house_no text)` returns the old columns plus `dob date, dob_estimated boolean` right after `age int` (`age` is now `person_age(p.dob)`).
  - `pending_household_changes()` returns the old columns with `age int` computed via `person_age(r.dob)`.
  - A `p_dob_estimated` of true with `p_dob` null is stored as false.

- [ ] **Step 1: Update the tests first** in `supabase/tests/rls-admin.sql` to the new interface (they will fail until the migration exists):
  - Inserts into `people` at lines ~74, ~885, ~1038: replace the `age` column with `dob`, values `current_date - interval 'N years' - interval '1 day'` for the same N (so ages stay N).
  - Line ~271: `where dob is not null`. Lines ~969, ~1014-1017, ~1862: `age` still comes from `household_detail` and still equals the same N.
  - Lines ~1757, ~1881, ~1889, ~1913: `request_household_change(..., p_dob := ...)` / `edit_household_member` calls use named arguments; the "impossible age" tests become future-date tests (`current_date + 1`) and a too-far-back test (`date '1800-01-01'`), expecting `'P0001'` and message `'date of birth'`; the edit assertion checks `person_age(dob) = 22`.
  - New assertions (name them clearly, use `t.ok` / `t.denied`):
    - `person_age(current_date - interval '30 years' - interval '2 days') = 30`, `... + interval '2 days') = 29`, `person_age(null) is null`.
    - `roll_age_to_dob(40) = date '1986-01-01'`, `roll_age_to_dob(null) is null`, `roll_age_to_dob(40, 2027) = date '1987-01-01'`.
    - Feb 29: `person_age(date '2000-02-29')` equals `extract(year from age(current_date, date '2000-02-29'))` today (same rule as TS).
    - Edit with `p_dob_estimated => true` stores `dob_estimated = true`; edit with null dob and `p_dob_estimated => true` stores false; the audit `after` object has keys `dob` and `dob_estimated` and no `age`.
    - A resident of another door cannot read `dob` (`select dob from people where id = <other>` returns no rows), and `household_detail` for a non-member door returns nothing.
    - Donor: a person with `share_blood_donor` and a 30-year-old DOB is in `directory()` with blood group; after `update people set dob = current_date - interval '10 years'` the blood group in `directory()` is null; with `dob = null` it is still returned.
    - `set_member_profile` with `p_share_blood_donor => true` on a 10-year-old DOB raises `'under 18'`.
    - `request_household_change` carries the DOB through `decide_household_change(approve)` into the new person (`person_age(dob)` and `dob_estimated` match the request).
    - `pending_household_changes()` returns a computed `age`.
- [ ] **Step 2: Run** `bash scripts/db-test.sh` — expect failures (columns/functions missing).
- [ ] **Step 3: Write the migration.** Order: add columns (both tables) → create `roll_age_to_dob`, `person_age`, `assert_valid_dob` → backfill `people` and pending/any `household_change_requests` rows via `roll_age_to_dob(age)` with `dob_estimated = true` where age is not null → drop the old signatures listed above and `household_detail`/`pending_household_changes` (return types change) and recreate them → rewrite bodies that read age by copying the latest definition and swapping `age` for `person_age(dob)` (or `p_dob`): `set_member_profile` (20261215110523), `directory()` (20261217060452), `decide_household_change` (calls the new `add_household_member`; 20261217033027) → drop `people.age` and `household_change_requests.age`, and replace the column-level update grant with `grant update (full_name, dob, dob_estimated, gender, relative_type, relative_name, phone, show_phone, hidden_from_directory) on people to authenticated` (revoke update first, as `20261210101041` does) → re-assert every revoke/grant for the recreated functions (see the bottom of `20261217033027` and `20261215104627`). Edit audit rows keep keys `dob`/`dob_estimated`. To get exact latest function bodies, read the named migrations (or run `pg_get_functiondef` in the scratch container left by `bash scripts/db-test.sh --keep`). Backfill header comment: states the 2026 default and that estimated rows are flagged.
- [ ] **Step 4: Run** `bash scripts/db-test.sh` — expect both RLS tests pass. If Docker is unavailable, say so and stop; do not substitute the live project.
- [ ] **Step 5: Commit** `feat: store date of birth, derive age (migration + db tests)`.

### Task 3: Demographics function for the Dashboard

**Files:**
- Modify: new migration `supabase/migrations/20261219HHMMSS_admin_demographics.sql` (keep separate from Task 2 so it can be reviewed alone), `supabase/tests/rls-admin.sql`

**Interfaces:**
- Produces: `admin_demographics() returns table (gender text, band text, n int)`; `gender` is `'F'|'M'|'O'|'unknown'`, `band` is `'u18'|'18-39'|'40-59'|'60+'|'unknown'`; one row per non-empty combination, counting every `people` row with `house_no is not null`; returns zero rows unless `is_admin()`. Band edges: under 18, 18-39, 40-59, 60 and over (same as `ageBand` in `web/src/lib/directoryFilter.ts`).

- [ ] **Step 1: Write failing tests** (admin + resident + anon sessions, as the neighbouring tests do): rows seeded with ages 17, 18, 39, 40, 59, 60 (dob `current_date - interval 'N years' - interval '1 day'`) land in `u18, 18-39, 18-39, 40-59, 40-59, 60+`; a person with null dob and gender `'F'` is `('F','unknown')`; null gender is `'unknown'`; a person with `house_no null` is not counted; `sum(n)` equals `count(*) from people where house_no is not null`; a resident gets zero rows; anon cannot execute (`'42501'`).
- [ ] **Step 2: Run** `bash scripts/db-test.sh` — expect failure.
- [ ] **Step 3: Implement** with `revoke execute ... from public, anon` and `grant execute ... to authenticated`.
- [ ] **Step 4: Run** `bash scripts/db-test.sh` — expect pass.
- [ ] **Step 5: Commit** `feat: admin_demographics for the dashboard`.

### Task 4: Seed script writes date of birth

**Files:**
- Modify: `scripts/build-seed.mjs` (line ~61), `scripts/build-seed.test.mjs` (line ~172)

**Interfaces:**
- Consumes: `roll_age_to_dob(int, int)` from Task 2.
- Produces: seed SQL inserts `dob, dob_estimated` instead of `age`: `roll_age_to_dob(<age or null>), <true if age present else false>`.

- [ ] **Step 1: Update the regex test** at `build-seed.test.mjs:172` to expect `insert into people (seed_id, house_no, full_name, dob, dob_estimated,` and `roll_age_to_dob(` in the values; add one case with an empty Age cell expecting `null, false`.
- [ ] **Step 2: Run** `node --test scripts/*.test.mjs` — expect that test to fail.
- [ ] **Step 3: Implement** in `build-seed.mjs` (reuse its existing `n()` helper for the age number).
- [ ] **Step 4: Run** `node --test scripts/*.test.mjs` — expect pass.
- [ ] **Step 5: Commit** `feat: seed script writes estimated date of birth`.

### Task 5: Directory age-range filter

**Files:**
- Modify: `web/src/lib/directoryFilter.ts`, `web/src/lib/directoryFilter.test.ts`, `web/src/components/FilterSheet.tsx`, `web/src/pages/Directory.tsx`

**Interfaces:**
- Consumes: `ageFromDob` (Task 1).
- Produces: `Filters` gains `ageRange: { min: number | null; max: number | null }`; `EMPTY_FILTERS.ageRange = { min: null, max: null }`; `activeGroups` counts it as one group when either bound is set; `applyFilters` keeps people whose `age` is within inclusive bounds (blank bound open; unknown age never matches an active range; `min > max` matches nobody); `export function ageRangeError(r: Filters['ageRange']): string | null` → `'The first age must not be above the second.'` when both set and `min > max`, else null.

- [ ] **Step 1: Write failing tests** in `directoryFilter.test.ts`: only-min, only-max, both inclusive edges (age 30 with `{30,40}` and `{20,30}` match), unknown age excluded when range set, included when range blank, `min > max` returns none, combines with `ageBands` and `gender` (AND), `activeGroups` counts the range once, `ageRangeError` messages. Existing tests that build `Filters` literals must still compile (use `EMPTY_FILTERS` spread).
- [ ] **Step 2: Run** `cd web && npm test` — expect failures.
- [ ] **Step 3: Implement** the lib changes; in `FilterSheet.tsx` add, for admins only under "Age", two numeric inputs "From" and "To" (`inputMode="numeric"`, digits only via `cleanAge`, max 3 chars) writing `draft.ageRange`; show `ageRangeError` text and disable Apply while it is non-null. `Directory.tsx` admin `load()` now selects `dob` instead of `age` and sets `age: ageFromDob(p.dob)`; the admin list's donor `blood_group` condition keeps today's rule (shown only when the computed age is known and 18 or more), now using that computed age.
- [ ] **Step 4: Run** `cd web && npm test && npm run lint && npm run build` — expect pass.
- [ ] **Step 5: Commit** `feat: age range filter in the admin directory`.

### Task 6: Date of birth on the member forms and household view

**Files:**
- Create: `web/src/components/DobField.tsx`
- Modify: `web/src/pages/AddFamilyMember.tsx`, `web/src/pages/MemberActions.tsx`, `web/src/pages/HouseholdDetail.tsx`, `web/src/lib/households.ts`, `web/src/lib/phone.ts` (remove `cleanAge` only if nothing else uses it after Task 5; Task 5's filter inputs use it, so keep it)

**Interfaces:**
- Consumes: `DobInput`, `EMPTY_DOB`, `initialDobInput`, `dobFromInput`, `ageFromDob`, `dobLabel` (Task 1); RPC signatures from Task 2.
- Produces: `DobField({ value: DobInput; onChange: (v: DobInput) => void })`: label "Date of birth"; a `type="date"` input with `max` = today; a checkbox "I only know the year" that swaps to a 4-digit year input; switching date→year keeps the year, year→date clears the date. `households.ts` member type gains `dob: string | null; dob_estimated: boolean`.

- [ ] **Step 1: Implement `DobField`** (no test beyond Task 1's helpers; it holds no logic of its own).
- [ ] **Step 2: Wire the forms.** Replace the Age input in both forms with `DobField`. On submit, `dobFromInput`; if `error`, show it and stop; pass `p_dob` and `p_dob_estimated` instead of `p_age` to `request_household_change` / `add_household_member` / `edit_household_member`. `MemberActions` starts from `initialDobInput(member.dob, member.dob_estimated)`. `ProfileFields` still receives `age`, now `ageFromDob(dobFromInput(value).dob)`.
- [ ] **Step 3: Household view.** `HouseholdDetail.tsx` shows age as before (`age` still returned) and, where the member's details are listed, `dobLabel(m.dob, m.dob_estimated)` next to it ("about 1984" is the cue to correct it).
- [ ] **Step 4: Verify** `cd web && npm test && npm run lint && npm run build` pass, then run the dev server (`cd web && npm run dev`) and, in the browser, edit a member whose DOB is estimated: confirm the field shows the year-only mode with the year, and saving without touching it leaves it estimated. Report if the app cannot be exercised (no local Supabase); do not point it at the live project with write actions.
- [ ] **Step 5: Commit** `feat: date of birth on add and edit family member`.

### Task 7: Dashboard gender and age card

**Files:**
- Create: `web/src/lib/demographics.ts`, `web/src/lib/demographics.test.ts`, `web/src/pages/DemographicsCard.tsx`
- Modify: `web/src/pages/Dashboard.tsx` (render `<DemographicsCard />` right after `<DonationsCard />`)

**Interfaces:**
- Consumes: RPC `admin_demographics()` (Task 3).
- Produces: `type DemoRow = { gender: string; band: string; n: number }`; `summarize(rows: DemoRow[]): { total: number; byGender: { F: number; M: number; O: number; unknown: number }; byBand: Record<'u18'|'18-39'|'40-59'|'60+'|'unknown', { F: number; M: number; O: number; unknown: number; total: number }> }`.

- [ ] **Step 1: Write failing tests**: empty rows → all zeros; mixed rows sum correctly; unknown gender/band land in `unknown`; totals equal the sum of `n`.
- [ ] **Step 2: Run** `cd web && npm test` — expect failure.
- [ ] **Step 3: Implement** `summarize`, and `DemographicsCard` following `DonationsCard.tsx` (fetch once, render nothing on error or empty). Card "People by gender and age": one line of gender totals, then a table of bands × Women/Men/Other/Unknown with a total column; counts only, plain table (no chart), note "Unknown means no date of birth or gender recorded."
- [ ] **Step 4: Run** `cd web && npm test && npm run lint && npm run build` — expect pass.
- [ ] **Step 5: Commit** `feat: gender and age card on the admin dashboard`.

### Task 8: Docs, privacy text, final verification

**Files:**
- Modify: `CLAUDE.md`, `web/src/pages/Privacy.tsx` (line ~31), `docs/superpowers/specs/2026-12-19-date-of-birth-design.md`

- [ ] **Step 1: `CLAUDE.md`:** in the 2026-12-16 "Occupation and blood group" decision change "no other personal fields (no emergency contact, date of birth, vehicles ...)" to drop "date of birth", and add a bullet "Date of birth (decided 2026-12-19, see its spec): replaces typed age ..." with the visibility rule and the 2026 backfill/estimated flag.
- [ ] **Step 2: Privacy page:** "age" in the electoral-roll sentence becomes "date of birth (an approximate one where only the roll's age was known)", still visible only to the person, household and committee.
- [ ] **Step 3: Spec correction:** the spec's non-goal says the seed script keeps writing age. Dropping `age` makes that impossible: replace with "the seed script writes an estimated DOB through `roll_age_to_dob`" and add `person_age` uses `Asia/Kolkata`.
- [ ] **Step 4: Full verification:** `cd web && npm test && npm run lint && npm run build`, `node --test scripts/*.test.mjs`, `bash scripts/db-test.sh`. All must pass; report any that could not run.
- [ ] **Step 5: Commit** `docs: record date of birth decision; privacy text`.
- [ ] **Step 6: Stop.** Do not merge, deploy or apply the migration. Hand back with the migration file path for Vinay's review.
