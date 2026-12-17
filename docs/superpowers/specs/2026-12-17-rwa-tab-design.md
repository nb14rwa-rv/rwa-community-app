# RWA tab: office bearers, events, notices, audit reports

Status: approved by the maintainer on 2026-12-17.

## Intent and why
Residents should find everything the association itself publishes in one place, and the committee should keep it
current without the maintainer. A third nav tab, RWA, beside Home and Directory.

## Goals
- Office bearers (name, designation, phone), upcoming events, notices and circulars, audit reports by financial year.
- Admins add, edit and delete every item. Residents read only.
- Notices move off Home; Home keeps only the door page.

## Non-goals / anti-goals
- No public page: the tab needs sign-in (verified resident or admin). Phone numbers and PDFs must not be scrapeable.
- No new role: "admin" is the only editor. Designations here are display text, not permissions (admin roles spec unchanged).
- No RSVP, comments, reminders or notifications. No paid services (zero budget).

## Constraints
- Supabase free tier; PDFs in a private Storage bucket, opened through short-lived signed URLs, max about 5 MB, PDF only.
- Every new table: RLS and an explicit `grant ... to authenticated` in the same migration, a line in `supabase/tests/rls-smoke.sql`.
- Migration file named with the version Supabase records when applied.

## Approaches considered
1. One table per section plus Storage bucket (chosen): simple RLS, each section edits independently.
2. One generic "documents/items" table with a type column: fewer migrations, but loose typing and awkward RLS/validation.
3. Public page via SECURITY DEFINER functions: rejected, exposes phones and PDFs and needs extra tested functions.

## Design
- Tables: `office_bearers` (name, designation, phone, sort_order), `events` (title, starts_on, place, note),
  `audit_reports` (fy_year, title, storage_path), existing `notices` (add admin create/edit/delete UI; keep pinned).
  Read: verified residents and admins. Write: `is_admin()`.
- Storage bucket `audit-reports`, private; read for verified residents/admins, write for admins.
- Page `/rwa` (`RwaPage`) with four sections in this order: Office bearers, Upcoming events (past dated events hidden),
  Notices and circulars (pinned first, then newest), Audit reports (newest year first; View opens signed URL, Download).
- Admin sees Add/Edit/Delete per section and a PDF upload on audit reports.
- Nav: Home, Directory, RWA for verified residents; admins also see it. Route guarded like `/directory`.

## Left to the builder
Exact form layout, date formatting, empty states, validation messages (follow existing patterns).
