# Subscription Badges Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show a paid / unpaid / none subscription badge on each door in the Households list, with no amounts.

**Architecture:** `household_cards()` gains a `sub_status text` column computed in SQL from `fee_charges` and `payments` for `current_fy()`. The web list reads it and renders a badge on the door tile, mapped by one pure helper.

**Tech Stack:** Postgres (Supabase migrations, `rls-smoke.sql`), React + Vite, node:test.

**Spec:** `docs/superpowers/specs/2026-12-15-subscription-badges-design.md`

## Global Constraints

- Only `fee_type = 'subscription'` counts; year is `current_fy()` (April to March).
- The list function returns `paid`, `unpaid` or `none` and no amount, payer name or date.
- `none` is neutral, never green.
- Colour is never the only signal: icon plus a visually hidden word.
- The new migration keeps `household_cards()` executable by `authenticated` only (never `anon`) and keeps every privacy rule already in it.
- Name the migration file with the version Supabase records when applied.

## Review Focus

- A door whose only subscription charge is partly paid is `unpaid`, not `paid`.
- A payment reversed by a correction (negative payment) makes the door `unpaid` again.
- A door with a charge for a past year only is `none`, not `unpaid`.
- A member whose `rwa_memberships.ended_on` is set is ignored (a sold plot is not red).
- A door with two charged members, one paid and one not, is `unpaid`.

---

### Task 1: sub_status in household_cards()

**Files:**
- Create: `supabase/migrations/<version>_household_cards_sub_status.sql`
- Modify: `supabase/tests/rls-smoke.sql`

**Interfaces:**
- Produces: `household_cards()` returns the existing columns plus `sub_status text` last, one of `'paid' | 'unpaid' | 'none'`.

- [ ] **Step 1: Add failing assertions to `rls-smoke.sql`** (as a signed-in resident, after the existing household_cards checks): insert fixtures as table owner for doors with each Review Focus case (partial payment, negative payment, past-year-only, ended membership, mixed pair) and assert `sub_status` for each door; assert the function's output columns are exactly the existing ones plus `sub_status`; assert `not has_function_privilege('anon','household_cards()','execute')`.
- [ ] **Step 2: Run `bash scripts/db-test.sh`.** Expected: FAIL (column `sub_status` does not exist).
- [ ] **Step 3: Write the migration.** `drop function household_cards()` then recreate it with the body from `20261211120417_home_page_functions.sql` plus `sub_status`: join `fee_charges fc` (year = `current_fy()`, fee_type subscription) to active `rwa_memberships` (same person and house, `ended_on is null`); paid amount is `coalesce(sum(payments.amount),0)`; `none` if no such charge, `unpaid` if any has paid < amount, else `paid`. Re-issue `revoke execute ... from public, anon` and `grant execute ... to authenticated`.
- [ ] **Step 4: Run `bash scripts/db-test.sh`.** Expected: all RLS tests pass.
- [ ] **Step 5: Commit** the migration and test.

### Task 2: Badge in the Households list

**Files:**
- Create: `web/src/lib/subBadge.ts`, `web/src/lib/subBadge.test.ts`
- Modify: `web/src/lib/households.ts` (add `sub_status: 'paid' | 'unpaid' | 'none'` to `Card`), `web/src/lib/households.test.ts` (fixture default `sub_status: 'none'`), `web/src/pages/Households.tsx`, `web/src/index.css`

**Interfaces:**
- Consumes: `Card.sub_status` from Task 1.
- Produces: `subBadge(status: Card['sub_status']): { tone: 'paid' | 'unpaid' | 'none'; icon: IconName | null; label: string }`.

- [ ] **Step 1: Write the failing test** `subBadge.test.ts`: `paid` gives tone `paid`, icon `check`, label `Subscription paid`; `unpaid` gives `x` and `Subscription not paid yet`; `none` gives icon `null` and label `No subscription due`; an unknown value (cast) behaves as `none`.
- [ ] **Step 2: Run `cd web && npm test`.** Expected: FAIL (module missing).
- [ ] **Step 3: Implement `subBadge`** in `web/src/lib/subBadge.ts` as a lookup with the `none` fallback.
- [ ] **Step 4: Run `cd web && npm test`.** Expected: PASS.
- [ ] **Step 5: Render the badge** on the card's door tile in `Households.tsx`: a class `sub-badge sub-<tone>` carrying the icon and the label as visually hidden text. In `index.css`: `.sub-paid` green, `.sub-unpaid` red, `.sub-none` neutral, text and icon contrast checked with `web/src/lib/contrast.ts`. No amounts anywhere.
- [ ] **Step 6: Verify** with `cd web && npm run lint && npm run build`, then check the page in the running dev server (`npm run dev`): green, red and neutral doors all show an icon.
- [ ] **Step 7: Commit.**

### Task 3: Rules and rollout

**Files:**
- Modify: `CLAUDE.md`

- [ ] **Step 1: Edit `CLAUDE.md` decisions:** replace "Residents see only paid or unpaid, never amounts. Don't show unpaid status in the directory." with the new rule (list shows paid/unpaid/none badge only; a household and admins see its own amounts), citing the spec.
- [ ] **Step 2: Apply the migration** to project `kdkdwvyqowxfpwpqpwxi` with `apply_migration` (project_id passed explicitly) and rename the file to the recorded version. Nothing shows to residents yet.
- [ ] **Step 3: Do not run `node scripts/deploy.mjs`** until the user confirms the FY2026 payments are entered (spec "Known risk").
- [ ] **Step 4: Commit.**
