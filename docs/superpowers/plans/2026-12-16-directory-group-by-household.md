# Directory: group by household Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The People tab shows one card per door, with that door's members listed inside, instead of one row per person.

**Architecture:** A pure, tested `groupByHouse` in `web/src/lib/profileUtils.ts` runs on the already-filtered rows; `PeopleDirectory` in `web/src/pages/Directory.tsx` renders one card per group. No database change.

**Tech Stack:** React + Vite, TypeScript, `node:test` (`cd web && npm test`).

**Spec:** `docs/superpowers/specs/2026-12-16-directory-ux-design.md`

## Global Constraints

- No new data shown, no migration, no head-of-family marker.
- Door order stays `localeCompare(..., undefined, { numeric: true })`; members sorted by `full_name`.
- Keep the first-12 rise animation and `motion-audit.test.ts` passing.
- A one-member card looks the same as a row does today.

## Review Focus

- Same door written with different case or spacing (`"12a"` vs `"12A "`): should be one card, not two. Rows come from the same column today, so this is a guard, tested by trimming and case-folding the grouping key only.
- Search matches one member of a four-person door: the card shows only the matching member, not the whole household.
- Door search (`"14"`) matches every member at that door: the card shows all of them.
- Empty input returns `[]` and the existing empty/no-match messages still show.
- Admin view: an unclaimed member keeps its "not claimed" tag inside the card.

---

### Task 1: `groupByHouse`

**Files:**
- Modify: `web/src/lib/profileUtils.ts`
- Test: `web/src/lib/memberProfile.test.ts`

**Interfaces:**
- Produces: `groupByHouse<T extends { house_no: string; full_name: string }>(rows: T[]): { house_no: string; members: T[] }[]`

- [ ] **Step 1: Write failing tests** in `memberProfile.test.ts` (import `groupByHouse`): 
  - `groupByHouse merges rows of one door, doors in numeric order, members by name`: rows `[{house_no:'10',full_name:'Zed'},{house_no:'9',full_name:'Amy'},{house_no:'10',full_name:'Bob'}]` gives door order `['9','10']` and door 10 members `['Bob','Zed']`.
  - `groupByHouse treats case and spacing in a door as one door`: `'12a'` and `' 12A '` give one group, `house_no` of the first row as written (trimmed).
  - `groupByHouse of nothing is nothing`: `[]` gives `[]`.
  - `search keeps only the matching member of a household`: `groupByHouse(filterDirectory(rows, 'bob', ''))` on a two-member door gives one group with one member.
- [ ] **Step 2:** `cd web && npm test` fails (`groupByHouse` not exported).
- [ ] **Step 3: Implement** `groupByHouse` in `profileUtils.ts` per the signature. Key on `house_no.trim().toLowerCase()`; display `house_no.trim()`; sort as in Global Constraints.
- [ ] **Step 4:** `cd web && npm test` passes.
- [ ] **Step 5: Commit** `profileUtils.ts` and `memberProfile.test.ts`, message "directory: groupByHouse".

### Task 2: One card per household

**Files:**
- Modify: `web/src/pages/Directory.tsx`, `web/src/index.css` (near `.dir-row`, line ~115)

**Interfaces:**
- Consumes: `groupByHouse` from Task 1; existing `shown` (filtered rows).

- [ ] **Step 1:** In `PeopleDirectory`, `const houses = useMemo(() => groupByHouse(shown), [shown])` and render `houses.map` into `li.dir-row.surface` (key `house_no`, rise on the first 12 as now). The door tile appears once; `.dir-body` holds one `.dir-member` per member containing the existing name, phone, occupation, donor tag and admin "not claimed" markup unchanged.
- [ ] **Step 2:** CSS: `.dir-member` is a flex column with `gap: 2px`; consecutive members are separated by a 1px divider (`border-top` on `.dir-member + .dir-member`) and `padding-top: 6px`. A single-member card must render identically to today.
- [ ] **Step 3:** Add a count line above the list when `loaded && !error && rows.length > 0`: `"{houses.length} houses"` when no search or group is active, else `"{people} people at {houses.length} houses"`, in `className="muted"`.
- [ ] **Step 4:** `cd web && npm test && npm run lint && npm run build` all pass.
- [ ] **Step 5:** Run the dev server, check at 375px width signed in as a resident and as admin: multi-member door, one-member door, search by a member's name, search by a door, blood filter, admin unclaimed tag. Screenshot each.
- [ ] **Step 6: Commit** on a new branch `feat/directory-households` (not `docs/badges-note`), including the spec and plan docs, message "directory: one card per household".

### Task 3: Critic review

- [ ] **Step 1:** Run the `design-critic` skill on the screenshots and fix real findings, or list them for Vinay. Stop and report before starting step 2 of the series.
