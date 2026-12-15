# Business directory by category, approval flow, and floating WhatsApp button

Date: 2026-12-15. Status: approved by Vinay ("yes" to the design in chat). Size: small-to-medium change.

## Intent
Make the Services directory feel like a local business guide: category rows that scroll sideways, the 58 businesses
from `14th block businesses.xlsx` loaded in, easy "add yours" for residents with admin approval, and one-tap
WhatsApp contact with the association from every page.

## Goals
- Directory grouped by category, one horizontal scroll row per category. Card: name, phone, Call, WhatsApp, Directions.
- Last card of every row is "+ Add yours". A category with no businesses shows only that card.
- "+" opens a bottom sheet: business name, address, contact number, category, door number. Submission is pending.
- Admins: approval queue (approve / reject), and an "Add business" form whose entries go live at once.
- Businesses can be mapped to a door number (see Door mapping).
- One-time import of the spreadsheet as admin-created, live listings.
- Floating WhatsApp button, bottom right, on every page including public ones, opening `https://wa.me/919731344233`,
  above the bottom nav and safe-area inset.

## Non-goals / anti-goals
- No Google Places/Maps API, photos or reviews: needs a billing account and card (breaks zero budget) and Google's
  terms restrict storing that content. Directions are a plain Maps link built from the address.
- No public business listing. Directory stays visible only to signed-in verified residents and admins.
- Not required: occupation, or a door number for imported shops.

## Decisions this changes (to record in CLAUDE.md)
- Previously a resident's own listing published immediately via `save_listing`. Now resident submissions are
  `pending` until an admin approves. Writes still go only through security-definer functions.
- Previously every listing belonged to a person (`person_id` not null). Now `person_id` is optional so admin-created
  shop listings need no resident.

## Approaches considered
1. Extend `business_listings` (status, address, door_no, nullable person_id). Chosen: reuses RLS, audit log,
   functions, UI and the existing 3-per-person cap.
2. New `businesses` table beside `business_listings`. Rejected: two directories, duplicated moderation.
3. Google Places-backed listings. Rejected: cost and terms (above).

## Design
**Data (one migration, named with the applied version):** add `status text check in ('pending','approved','rejected')
default 'approved'`, `address text`, `door_no text` (nullable; validated against existing house numbers when given),
`website text`; drop `not null` on `person_id`. Hidden stays as the admin takedown. RLS stays admin-only on the table;
`rls-smoke.sql` gets lines for the new columns/behaviour.
**Functions:** `save_listing` gains address and door; residents' inserts are forced to `pending`, a resident edit of an
approved listing returns it to `pending`; admin saves are `approved`. New `set_listing_status(id, status)` (admin,
audited). `list_services` returns approved, non-hidden rows to residents (the submitter also sees their own pending);
admins also get pending/hidden, flagged. New `pending_listings()` for the queue. Execute granted to `authenticated`
only, none to `anon`.
**Door mapping:** door number is required for resident submissions (they live somewhere) and optional for admin
entries and the import. Unmapped imported rows show "Door not set" to admins only; residents just see the business.
**Web:** `Services.tsx` becomes category rows (CSS scroll-snap, keyboard-focusable, reduced-motion safe); sheet form
reuses `validateListing` extended with address and door; admin queue under the existing Admin page; a
`WhatsAppFab` component mounted once in `App.tsx` outside route/auth gating. Category list gets a few additions
from the spreadsheet (pets, education/academy, travel, courier, salon/beauty, supermarket/store) as needed.
**Import:** `scripts/build-businesses-import.mjs` reads a CSV exported from the sheet (script like
`export-roll.py`), proposes a category per row by keyword, writes a gitignored SQL file plus a counts-only report.
Vinay reviews categories before it is applied. Listings with no phone stay, with Call hidden. No resident data
is committed; the spreadsheet and generated SQL stay out of git.

## Tests
- `services.test.ts`: validation (address, door), category grouping, Directions/WhatsApp hrefs.
- `rls-smoke.sql`/`rls-admin.sql`: resident cannot approve, cannot see others' pending, anon sees nothing;
  admin approve/reject works and is audited.
- Import script test on a synthetic fixture under `scripts/fixtures/`.

## Left to the builder
Exact card visuals (match existing theme and door-tile cards), the keyword-to-category map, and the empty-state copy.

## Open item
Whether the sheet's businesses are home-based or shops is unanswered. The design works either way (door optional
for imported rows); admins fill doors in later if they are home-based.
