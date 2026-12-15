# Business directory by category, approvals and WhatsApp button — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the Services directory into horizontal category rows with an "add yours" card, admin-approved submissions, an imported set of 58 local businesses, and a floating WhatsApp button on every page.

**Architecture:** Extend `business_listings` (status, address, door_no, website; person, phone and description become optional) and rework the security-definer functions. The web side groups `list_services` rows by category in a pure helper, renders scroll rows plus a bottom-sheet form, adds an admin queue to the Admin page, and mounts one `WhatsAppFab` in `App`. A one-off script turns the spreadsheet into a gitignored SQL import.

**Tech Stack:** Postgres/Supabase (SQL migration, plpgsql), React + Vite + TypeScript, `node:test`, Node `.mjs` scripts, Python 3 + openpyxl for the sheet export.

**Spec:** `docs/superpowers/specs/2026-12-15-business-directory-and-whatsapp-design.md`

## Global Constraints
- Zero budget: no Google Maps/Places API, no key. Directions are a plain `https://www.google.com/maps/search/?api=1&query=<encoded>` link.
- Association WhatsApp number is `+91 97313 44233`, i.e. `https://wa.me/919731344233`.
- Directory stays visible only to signed-in verified residents and admins; `anon` gets no execute and no table privilege.
- Any new/changed function: `revoke execute ... from public, anon`, then `grant execute ... to authenticated`; a test line in `supabase/tests/rls-admin.sql`.
- Resident writes only through security-definer functions; the table stays admin-only under RLS.
- Never commit resident data, CSV/XLSX or generated import SQL (gitignored `seed-data/`); synthetic fixtures live in `scripts/fixtures/`.
- Migration file is named with the version Supabase records when applied. Applying to the remote project (`kdkdwvyqowxfpwpqpwxi`, pass `project_id` explicitly) needs Vinay's confirmation first.
- Work on branch `feat/business-directory`; commit messages end with the two attribution lines from the session reminder.

## Review Focus
- A business with no phone (about 20 of 58): Call/WhatsApp hidden, never `tel:+null` (Task 2 test, Task 4 render).
- A resident calling `save_listing` cannot set approved, cannot approve their own, cannot read or edit another person's pending row (Task 1 tests).
- Door number typed in lower case or with spaces ("91a ") must match `houses.house_no` ("91A"); an unknown door is rejected with a clear message (Task 1 + Task 2 tests).
- A category with only pending/hidden rows shows just the "+" card to residents (Task 2 test on `groupByCategory`).
- Importing twice must not duplicate businesses (Task 3 test).
- The WhatsApp button must not cover the bottom tab bar, the sheet's Save button, or sit under the on-screen keyboard (Task 6 manual check at 375px).

---

### Task 1: Database — listing status, address, door, approval functions

**Files:**
- Create: `supabase/migrations/20261215000000_business_directory.sql` (rename to the version Supabase records on apply)
- Modify: `supabase/tests/rls-admin.sql` (listing block at ~line 1349), `supabase/tests/rls-smoke.sql` (line for the new functions)

**Interfaces:**
- Produces (SQL), all `security definer`, execute to `authenticated` only:
  - `save_listing(p_id uuid, p_person_id uuid, p_category text, p_business_name text, p_description text, p_address text, p_door_no text, p_contact_phone text, p_website text) returns uuid` — replaces the old 7-arg version (drop it).
  - `set_listing_status(p_id uuid, p_status text) returns void` (admin; `approved` or `rejected`).
  - `pending_listings() returns table (id uuid, category text, business_name text, address text, door_no text, contact_phone text, submitted_by text, submitter_house text, created_at timestamptz)` (admin only).
  - `list_services(p_category text, p_q text)` now returns `id, person_id, category, business_name, description, address, door_no, contact_phone, website, owner_name, house_no, hidden, status`.
  - `person_listings(p_person_id uuid)` now also returns `status, address, door_no`.
- Columns: `status text not null default 'approved' check in ('pending','approved','rejected')`, `address text`, `door_no text references houses(house_no)`, `website text`. `person_id`, `description`, `contact_phone` lose `not null` (keep their length/format checks for non-null values). Category check is replaced to add `pet_care, travel_courier, store_supermarket, academy_classes, astrology, building_materials`.

- [ ] **Step 1: Write the failing tests in `rls-admin.sql`.** Update the existing listing block to the 9-arg `save_listing`, then add assertions: resident save returns a row whose `person_listings` status is `pending`; resident edit of it stays `pending`; an unknown door (`'ZZZ9'`) is denied (`P0001`, `door`); door `'91a '` is accepted and stored as `91A` (pick a house that exists in the test fixture); resident cannot call `set_listing_status` (`P0001`, `admins only`) and `pending_listings()` (same); another resident's `list_services` does not contain the pending row; admin sees it in `pending_listings()`, approves with `set_listing_status`, then the other resident does see it; admin `save_listing(null, null, ...)` with no person, no phone and no description creates an `approved` row with `person_id is null`; the 3-per-person cap counts non-rejected rows only; anon is denied on all four functions (`42501`); direct table read still returns 0 rows for a resident.
- [ ] **Step 2: Run `bash scripts/db-test.sh`.** Expected: FAIL on the new assertions (function signature missing).
- [ ] **Step 3: Write the migration.** Order: alter columns and constraints; `drop function save_listing(uuid, uuid, text, text, text, text, text)`; create the functions above, keeping `log_action` calls (`listing_created`, `listing_updated`, new `listing_approved`, `listing_rejected`) and the existing `is_admin()`, `is_verified_resident()`, `my_person_id()` helpers. Rules inside `save_listing`: non-admin → person is `my_person_id()`, door required, row forced to `pending` on insert and on edit; admin → `approved`, person and door optional; door is `upper(regexp_replace(p_door_no, '\s', '', 'g'))` and must exist in `houses`; phone normalised exactly as today when given. `list_services` shows approved, non-hidden rows (and not `hidden_from_directory` owners) to residents plus the caller's own pending rows; admins see everything, flagged; `owner_name` is null when `person_id` is null and `house_no` is `coalesce(door_no, p.house_no)`. Grants as in Global Constraints, including `grant select, insert, update, delete on business_listings to authenticated` retained.
- [ ] **Step 4: Add the `rls-smoke.sql` line** asserting `anon` has no execute on `set_listing_status`, `pending_listings` and the new `save_listing`.
- [ ] **Step 5: Run `bash scripts/db-test.sh`.** Expected: PASS for both RLS files.
- [ ] **Step 6: Commit** `supabase/migrations/20261215000000_business_directory.sql` and the two test files: "feat(db): listing approval, address, door and optional owner".

### Task 2: Web library — types, categories, grouping, links, validation

**Files:**
- Modify: `web/src/lib/services.ts`, `web/src/lib/services.test.ts`

**Interfaces:**
- Produces: `CATEGORIES` gains the six new values with labels `Pet care`, `Travel / courier`, `Store / supermarket`, `Academy / classes`, `Astrology`, `Building materials`; `other` stays last. `Listing`/`Service` gain `status: 'pending'|'approved'|'rejected'`, `address: string|null`, `door_no: string|null`, `website: string|null`; `contact_phone`, `description` and `owner_name` become `string|null`. `ListingForm` becomes `{ category, business_name, description, address, door_no, contact_phone, website }` (all strings).
  - `groupByCategory(rows: Service[]): { category: string; label: string; items: Service[] }[]` — one entry per `CATEGORIES` value in order, empty `items` included, rows within an entry sorted by name.
  - `directionsHref(s: { business_name: string; address: string | null }): string | null` — null when no address.
  - `associationWhatsappHref(): string` (returns `https://wa.me/919731344233`).
  - `callHref`, `whatsappHref` and `displayPhone` accept `string | null` and return `null`/`''` for null (callers hide the button).
  - `validateListing(f, { isAdmin }: { isAdmin: boolean }): string | null` — name 2–80 chars; address required for residents, ≤200; door required for residents, ≤12 chars, no spaces after trim; phone required for residents, valid when given; description ≤300 when given; website, when given, starts `http://` or `https://`.

- [ ] **Step 1: Write failing tests** in `services.test.ts`: `groupByCategory` returns all categories incl. empty ones and keeps `other` last; `directionsHref({business_name:'A B', address:'1st Cross, NGEF'})` equals `https://www.google.com/maps/search/?api=1&query=A%20B%2C%201st%20Cross%2C%20NGEF` and is null with no address; `associationWhatsappHref()` is exactly `https://wa.me/919731344233`; `callHref(null) === null`; resident validation fails without door/address/phone while admin validation passes with only a name and category; update the migration-sync test to read **all** migrations that mention `category in (` and compare against the **last** one.
- [ ] **Step 2: Run `cd web && npm test`.** Expected: FAIL.
- [ ] **Step 3: Implement** the changes above in `services.ts`; keep `categoryLabel`.
- [ ] **Step 4: Run `cd web && npm test && npm run build`.** Expected: tests PASS; the build will fail until Task 4 updates callers — fix only type errors in `services.ts` here and note the remaining ones.
- [ ] **Step 5: Commit** "feat(web): services library for categories, grouping and links".

### Task 3: Import script for the businesses spreadsheet

**Files:**
- Create: `scripts/export-businesses.py`, `scripts/build-businesses-import.mjs`, `scripts/businesses-lib.mjs`, `scripts/businesses-lib.test.mjs`, `scripts/fixtures/businesses.csv`
- Modify: `.gitignore` only if `seed-data/` outputs are not already ignored (check first)

**Interfaces:**
- `export-businesses.py <xlsx> <outdir>` writes `<outdir>/businesses.csv` with header `name,address,phone,website` (use `python -I`, UTF-8, same helper style as `export-sites.py`).
- `businesses-lib.mjs` exports `guessCategory(name: string): string` (keyword map to the Task 1 category values, default `other`) and `buildInsertSql(rows: {name,address,phone,website}[]): string`.
- `build-businesses-import.mjs <businesses.csv>` writes `seed-data/businesses-import.sql` and a counts-only `seed-data/businesses-report.txt` (rows, per category, no phone, no address).

- [ ] **Step 1: Write failing tests** in `businesses-lib.test.mjs` using the synthetic fixture (8 fake rows, including a missing phone, a missing website, a name with an apostrophe, and a duplicate phone on two names): `guessCategory('Anjali beauty parlour') === 'beautician'`, `'Pookie\'s Cat Haven'` → `pet_care`, `'Eshwari Travels'` → `travel_courier`, unknown → `other`; `buildInsertSql` escapes `'`, stores 10-digit phones as `91…`, writes `null` for missing phone/website, sets `status 'approved'` and `person_id null`, and guards each row with `where not exists (select 1 from business_listings where lower(business_name) = lower('<name>'))` so a re-run adds nothing.
- [ ] **Step 2: Run `node --test scripts/businesses-lib.test.mjs`.** Expected: FAIL.
- [ ] **Step 3: Implement** the lib, the build script and the Python export. Description left null; `address` kept as given in the sheet.
- [ ] **Step 4: Run `node --test scripts/*.test.mjs`.** Expected: PASS. Then run the real export and build against `C:\Users\vinay\OneDrive\Documents\14th block businesses.xlsx` into `seed-data/`, and show Vinay the per-category counts and the `other` list so he can correct guesses. Do not apply the SQL yet.
- [ ] **Step 5: Commit** scripts and the fixture only: "feat(scripts): import local businesses from the spreadsheet".

### Task 4: Directory UI — category rows, add card, bottom sheet

**Files:**
- Modify: `web/src/pages/Services.tsx`, `web/src/pages/ListingForm.tsx`, `web/src/pages/PersonListings.tsx`
- Create: `web/src/pages/BusinessRow.tsx` (one category row), `web/src/components/BottomSheet.tsx`, `web/src/pages/services.css`

**Interfaces:**
- Consumes: Task 2 helpers; RPCs `list_services`, `save_listing` (9 args), `set_listing_hidden`.
- Produces: `BottomSheet({ open, title, onClose, children })` — dialog role, focus trap, Escape and backdrop close, restores focus, `max-height: 90dvh` scrolling body; `BusinessRow({ category, label, items, isAdmin, onAdd, onChanged })`.

- [ ] **Step 1: Rework `Services.tsx`.** Keep the search box and category `select` (the select scrolls to that row). Load once with `list_services(null, q)`; render `groupByCategory(rows)` as `<section>` per category with an `<h3>` and a horizontal scroll-snap list. Cards show name, address (muted), door line (admin-only "Door not set" when null), Call and WhatsApp buttons only when a phone exists, "Directions" when `directionsHref` is non-null, a "Pending approval" tag on the viewer's own pending rows, and the admin Hide/Unhide button. The last item of each row is a dashed "+ Add yours" card; tapping it opens the sheet with that category preselected. Rows are keyboard-scrollable (`tabindex=0`, `role="list"`), snap with `scroll-snap-type: x proximity`, and animation respects `prefers-reduced-motion`. Remove the "List my services" toggle's reliance on `PersonListings` for creation; keep a "My listings" button that opens `PersonListings` in the sheet for edit/delete and shows each row's status.
- [ ] **Step 2: Rework `ListingForm.tsx`** to the new fields (category select, business name, address, contact number, door number, optional website and description), calling the 9-arg `save_listing`. For residents prefill door with their own house; after save for a non-admin show "Sent to the committee for approval" instead of closing silently.
- [ ] **Step 3: Style** in `services.css` using existing tokens and the `surface`/`glass` classes; card width about 240px, empty-state card same size.
- [ ] **Step 4: Verify.** Run `cd web && npm run lint && npm test && npm run build` (all must pass, including `motion-audit.test.ts` and `contrast.test.ts`). Run `npm run dev`, sign in, and check at 375px: rows scroll sideways, an empty category shows only "+", the sheet opens/closes with keyboard, and a submitted listing appears as "Pending approval" to the submitter only.
- [ ] **Step 5: Commit** "feat(web): categorised business directory with add sheet".

### Task 5: Admin — approval queue and add business

**Files:**
- Create: `web/src/pages/ListingsSection.tsx`
- Modify: `web/src/pages/Admin.tsx` (mount next to `InvitesSection`)

**Interfaces:**
- Consumes: `pending_listings()`, `set_listing_status(p_id, p_status)`, `ListingForm` with `personId: null` and an `isAdmin` prop that relaxes required fields via `validateListing(f, { isAdmin: true })`, `BottomSheet`.
- Produces: `ListingsSection()` — heading "Business listings", a pending list (name, category, address, door, phone, submitted by and house) with Approve and Reject buttons, and an "Add business" button opening the sheet. Empty queue shows `StateMessage` "Nothing waiting."

- [ ] **Step 1: Implement `ListingsSection.tsx`** and mount it in `Admin.tsx`. Errors from the RPCs show with `StateMessage kind="error"`; the list reloads after each action.
- [ ] **Step 2: Verify.** `cd web && npm run lint && npm test && npm run build`. In `npm run dev` as admin: approve a pending item and see it in the directory; add a business with only a name and category and see it live; a non-admin cannot reach `/admin`.
- [ ] **Step 3: Commit** "feat(web): admin approval queue and add business".

### Task 6: Floating WhatsApp button

**Files:**
- Create: `web/src/components/WhatsAppFab.tsx`, `web/src/components/fab.css`
- Modify: `web/src/App.tsx` (render `<WhatsAppFab />` once inside `BrowserRouter`, outside `Routes`, so it shows on public and signed-in pages)

**Interfaces:**
- Consumes: `associationWhatsappHref()` from Task 2, `Icon` name `message-circle`.
- Produces: `WhatsAppFab()` — an `<a href target="_blank" rel="noopener noreferrer" aria-label="Chat with the association on WhatsApp">` fixed at the bottom right.

- [ ] **Step 1: Implement** with background `#128C7E` and a white icon (3:1 non-text contrast), 56px circle, `position: fixed; right: calc(16px + env(safe-area-inset-right))`, `bottom: calc(88px + env(safe-area-inset-bottom))` under 700px to clear `.tabbar`, `bottom: 20px` from 700px up; `z-index` above the page and tab bar but below `BottomSheet`; hover/press uses existing motion tokens and respects `prefers-reduced-motion`.
- [ ] **Step 2: Verify.** `cd web && npm run lint && npm test && npm run build`. In dev check at 375px and 1280px on `/privacy` (signed out) and `/` (signed in): button visible, link points to `https://wa.me/919731344233`, it does not cover the tab bar or the sheet's Save button.
- [ ] **Step 3: Commit** "feat(web): floating WhatsApp button for the association".

### Task 7: Docs, full verification, handoff

**Files:**
- Modify: `CLAUDE.md` (the "Services directory" and "Public pages" lines), `supabase/tests/README.md` only if it lists the tested functions

- [ ] **Step 1: Update `CLAUDE.md`:** services directory now has admin approval for resident submissions, optional person, address and door, imported local businesses, no Google Maps API (directions links only), and a floating WhatsApp button on every page (`+91 97313 44233`); date it 2026-12-15 and link the spec.
- [ ] **Step 2: Run the full suite:** `bash scripts/db-test.sh`, `node --test scripts/*.test.mjs`, `cd web && npm run lint && npm test && npm run build`. Expected: all PASS.
- [ ] **Step 3: Commit** "docs: record business directory decisions".
- [ ] **Step 4: Stop and ask Vinay** before (a) applying the migration to Supabase project `kdkdwvyqowxfpwpqpwxi` and renaming the file to the recorded version, (b) running the import SQL there after he has reviewed categories, (c) opening the PR and deploying with `node scripts/deploy.mjs` from `main`.
