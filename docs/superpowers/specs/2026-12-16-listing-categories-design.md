# Dynamic listing categories (add by admins, suggest by residents)

Date: 2026-12-16. Status: approved by Vinay ("yes, go ahead"). Size: small-to-medium change.

## Intent
Dry cleaning and solar need categories, and more will come. Categories stop being a fixed list: admins add them
directly, residents suggest them and an admin approves.

## Decisions this changes
- CLAUDE.md said "category from a fixed list". It becomes a list kept in the database, extendable by admins, and by
  residents with approval. Reversal recorded in CLAUDE.md.

## Goals
- Seed the 30 existing categories plus `dry_cleaning` (Dry cleaning) and `solar` (Solar).
- Admin "Add category" (live at once). Resident "Suggest a new category" in the add sheet: the listing and category are
  both held; approving the listing approves the category; rejecting it removes a category nobody else uses.
- Names that differ only by case, spacing or punctuation reuse the existing category (no duplicates).
- Directory rows come from the database list; a suggested category appears only once approved.

## Non-goals
- No rename/delete/reorder UI for categories (SQL for now). No collapsing of empty rows (revisit if the page gets long).

## Approaches
1. Categories table + FK replacing the CHECK, `save_listing` takes an optional new-category name. Chosen: keeps one
   write path (security definer), one approval step.
2. Free-text category column on listings. Rejected: duplicates and spam, no rows to render for empty categories.
3. Keep the fixed list, add two values by migration. Rejected: does not meet "users/admins can add".

## Design
- Table `listing_categories(slug pk, label, status approved|pending, sort_order, created_by, created_at)`, unique on the
  label with case/punctuation removed, RLS admin-only, `grant select, insert, update, delete ... to authenticated`.
- `business_listings.category` becomes an FK (on update cascade); the CHECK goes.
- Functions (security definer, authenticated only): `list_categories()` (approved for residents; admins also pending),
  `add_category(label) returns text` (admin; returns the existing slug on a duplicate), `save_listing(... , p_new_category)`
  (resident: creates a pending category; admin: approved), `set_listing_status` (approve also approves the pending
  category; reject re-files the listing under `other` and deletes a pending category nobody else uses),
  `pending_listings()` gains `category_label` and `category_pending`.
- Web: `useCategories()` hook replaces the static list; form select ends with "Suggest/Add a new category" which reveals a
  text box; admin queue shows "New category: X"; admin section gets an "Add category" form.
