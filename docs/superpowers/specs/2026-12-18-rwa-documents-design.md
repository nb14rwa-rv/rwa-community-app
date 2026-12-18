# RWA tab round 2: office bearer photos and documents by year (design, 2026-12-18)

Follows `2026-12-18-rwa-feed-design.md` (Round 1). Approved in conversation 2026-12-18.

## Goals
- Office bearers show as a horizontally scrolling row of photo cards at the top of the RWA tab (photo or initials, name, designation, phone), so residents recognise their representatives.
- Documents are grouped by financial year, latest year open. Each year has at most one **Audit report** (replaced when a new one is uploaded) and any number of **Other documents** (title required, e.g. AGM minutes, bye-laws).

## Non-goals
Round avatars (the theme forbids radius above 12px, so photos are rounded squares), categories beyond audit/other, document search, per-document access levels. Reading stays signed-in verified residents and admins; only admins write (unchanged RLS and the private `audit-reports` bucket, 5 MB, PDF/Word/Excel).

## Design
- Migration: `audit_reports.kind text not null default 'other' check in ('audit','other')` and a unique partial index on `fy_year where kind = 'audit'`. The table keeps its name.
- Helpers in `web/src/lib/rwa.ts`: `groupDocsByYear(rows)` (years newest first; per year the audit row or null, others newest first) and `initials(name)`.
- `RwaDocuments` replaces `RwaReports`. Admin upload form: year, type (Audit report / Other document), name (required for Other), file. Uploading an audit report for a year that has one asks to replace it: the row is updated to the new file and the old file removed.
- `RwaBearers` becomes the card row; admin Edit/Delete/Add keep working.

## My calls
Bearers go above the feed (a short row) because recognising representatives was the ask. A year appears only once it has a document.
