# Dynamic listing categories — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (inline). Steps use checkbox syntax.

**Goal:** Move directory categories into the database so admins can add them and residents can suggest them with approval; add Dry cleaning and Solar.
**Architecture:** `listing_categories` table + FK, security-definer functions, a `useCategories` hook feeding the existing directory UI.
**Tech Stack:** Postgres/Supabase SQL, React + Vite + TypeScript, node:test.
**Spec:** `docs/superpowers/specs/2026-12-16-listing-categories-design.md`

## Global Constraints
- Same rules as the business directory: RLS + `grant ... to authenticated` in the same migration, no `anon` access, a line in `supabase/tests/rls-smoke.sql`, tests in `rls-admin.sql`.
- Migration file is renamed to the Supabase-recorded version on apply; applying to `kdkdwvyqowxfpwpqpwxi` needs Vinay's confirmation.
- Radius cap 12px, no `transition: all` (motion-audit test).

## Review Focus
- "Plumber", " plumber ", "PLUMBER!" all resolve to the existing category (Task 1 test).
- A resident cannot create or approve a category except through `save_listing` (Task 1 test).
- Rejecting the only listing of a pending category leaves no orphan category (Task 1 test).
- A listing whose category is not yet approved still shows to its owner, under Other (Task 2 test).

### Task 1: Database
**Files:** Create `supabase/migrations/20261215050532_listing_categories.sql`; modify `supabase/tests/rls-admin.sql`, `rls-smoke.sql`.
**Interfaces (produces):** table `listing_categories`; `list_categories() returns table(slug text, label text, status text)` ordered by `sort_order, label`; `add_category(p_label text) returns text`; `save_listing(p_id, p_person_id, p_category, p_business_name, p_description, p_address, p_door_no, p_contact_phone, p_website, p_new_category text default null) returns uuid` (replaces the 9-arg one); `pending_listings()` adds `category_label text, category_pending boolean`.
- [ ] Step 1: add failing tests to `rls-admin.sql` (resident direct insert into `listing_categories` denied `42501`; anon `list_categories` denied; admin `add_category('Dry Cleaning!')` twice returns the same slug; resident `save_listing(..., p_new_category => ' plumber ')` reuses `plumber`; resident suggests 'Pet Taxi' → category pending, absent from another resident's `list_categories`, present in the admin queue with `category_pending`; approve → visible to residents; second suggestion rejected → category gone and listing re-filed under `other`) and the smoke line. Run `bash scripts/db-test.sh`: FAIL.
- [ ] Step 2: write the migration per the design (seed 32 rows, `other` last by `sort_order`, normalised-label unique index, drop old 9-arg `save_listing`, replace `set_listing_status` and `pending_listings`, revoke from `public, anon`, grant to `authenticated`). Run `bash scripts/db-test.sh`: PASS.
- [ ] Step 3: commit.

### Task 2: Web library and hook
**Files:** modify `web/src/lib/services.ts`, `services.test.ts`; create `web/src/lib/useCategories.ts`.
**Interfaces:** `type Category = { slug: string; label: string; status: 'approved' | 'pending' }`; `groupByCategory(rows: Service[], categories: Category[])` (one entry per approved category in given order, `other` last, unknown/pending categories fall into `other`); `categoryLabel(value: string, categories: Category[])`; `validateListing(f, { isAdmin })` where `ListingForm` gains `new_category: string` and category may be `'__new__'` (then `new_category` must be 2 to 40 characters); `useCategories(): { categories: Category[]; reload: () => Promise<void> }`; remove the static `CATEGORIES` and the migration-sync test.
- [ ] Step 1: rewrite the affected tests (grouping with explicit categories, `other` last, pending category rows fall into `other`, `__new__` validation). Run `cd web && npm test`: FAIL.
- [ ] Step 2: implement; run tests: PASS. Commit.

### Task 3: UI
**Files:** modify `ListingForm.tsx`, `Services.tsx`, `BusinessRow.tsx` (label only if needed), `PersonListings.tsx`, `ListingsSection.tsx`.
- [ ] Step 1: form select from `useCategories()` plus "Suggest a new category" (admins: "Add a new category"), revealing a text input, sent as `p_new_category`; `Services` jump select and rows from the hook; `PersonListings` labels from the hook; queue shows a "New category: X" tag; `ListingsSection` gains an "Add category" input + button calling `add_category` then `reload`.
- [ ] Step 2: `cd web && npm run lint && npm run build && npm test`: pass. Commit.

### Task 4: Docs and import script
- [ ] Add `dry_cleaning` (`dry clean`) and `solar` (`solar`, `sunfactory`) keywords to `scripts/businesses-lib.mjs` with a test in `businesses-lib.test.mjs`; update CLAUDE.md (decision reversed, dated 2026-12-16); run the full suite (`bash scripts/db-test.sh`, `node --test scripts/*.test.mjs`, `cd web && npm run build && npm test`); commit. Stop before applying to Supabase.
