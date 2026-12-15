# Notes for Claude Code

This repo is the RWA community app for Nagarabhavi 2nd Stage 14th Block. Vinay is the sole builder and maintainer.

## Decisions already made (don't re-litigate)
- Zero budget and open source (MIT). It runs on free tiers only: Supabase free, Cloudflare Pages/Netlify free subdomain, GitHub Actions.
- Browser PWA, React + Vite. No native app.
- Login is Google sign-in (identity) plus a voter-ID link to the roll entry (committee approval is the fallback), which replaces the per-house invite code. No SMS, no payment gateway.
- Public pages need no login (decided 2026-12-11, see `docs/superpowers/specs/2026-12-11-public-lookup-and-events-design.md`): events and notices, and a door-number lookup that returns only the head of family as first name plus surname initial (one door at a time, no search, no listing, opt-out available). Everything else, and all editing, needs sign-in, or the committee edits on a resident's behalf.
- Payments are UPI links/QR to the RWA bank account, with a note like `RWA-91A-O-2026` (O = owner, T = tenant). Any admin records payments in the app (audited, append-only, corrections are reversals): UPI/bank need the bank reference, cash needs the paper receipt number and received-by name. No receipt photos (decided 2026-12-12, see `docs/superpowers/specs/2026-12-12-record-payments-and-new-members-design.md`).
- Fees are per member, not per plot. There is a one-time membership fee (life members) and a yearly subscription (life members and tenants), each Rs 500 before 2026 and Rs 1000 from 2026. On a rented house, both the owner and the tenant pay the subscription. Vacant sites (82) are not charged.
- Subscription badges (decided 2026-12-15, see `docs/superpowers/specs/2026-12-15-subscription-badges-design.md`): supersedes the old "never show unpaid status in the directory" rule. The Households list shows every signed-in resident a green (paid) or red (not paid) badge per door for the current financial year's subscription (`sub_status` in `household_cards()`), never an amount. A household and admins see their own amounts through `household_fees`. Do not deploy the web change until the year's payments are entered.
- Only life members vote at the AGM. Tenants are RWA members but don't vote. When a plot is sold, life membership ends and the new owner re-registers.
- Services directory (decided 2026-12-12): optional business listings (up to 3 per person: category from a fixed list, name, description, area, a contact number typed on the listing). Visible only to signed-in verified residents and admins, never public. A resident writes only their own listings through `save_listing`/`delete_listing` (a deliberate narrow exception to admin-only writes), any admin can edit anyone's or hide a listing. Occupation is never required of anyone.
- Business directory v2 (decided 2026-12-15, see `docs/superpowers/specs/2026-12-15-business-directory-and-whatsapp-design.md`): supersedes the immediate-publish rule above. Category rows with an "add yours" card; a resident's submission (name, address, phone, category, door number) is `pending` until an admin approves it, and editing an approved listing sends it back to pending. Admins add businesses directly (live at once); a listing may have no person, door, phone or description (imported shops). The local business list was imported from a spreadsheet by `scripts/build-businesses-import.mjs`. No Google Maps/Places API or photos/reviews (needs billing, breaks zero budget): Directions are a plain Maps search link. A floating WhatsApp button (+91 97313 44233) shows on every page, public ones included. That is the only association number: the sign-in "Ask the committee for an invite" request uses it too (no `VITE_SUPPORT_WHATSAPP` setting).
- Listing categories (decided 2026-12-16, see `docs/superpowers/specs/2026-12-16-listing-categories-design.md`): supersedes the fixed category list. Categories live in `listing_categories`; admins add them directly (`add_category`), residents suggest one with a listing and an admin approves the listing and category together. Names differing only by case, spacing or punctuation are one category.
- Voter roll data (name, age, gender, relative) is imported. Age, gender and relatives are visible only to the person, their household and admins. The directory shows only name and house number, plus phone if the person opts in.
- No visitor management (not gated). Reminders go out manually in the WhatsApp group (373 members, about one per house), sent by Vinay. The app drafts the text.
- Committee roles are term-bound, and a new admin needs a second admin's approval.

## Resource scope (this session touches only these)
- Supabase project ref: `kdkdwvyqowxfpwpqpwxi`. Pass it explicitly as `project_id` on every Supabase MCP call. Never list or switch projects.
- Cloudflare: Pages project `nb14-rwa` (https://nb14-rwa.pages.dev) on the RWA account (wrangler login `nb14.rwa`). Pass `--project-name nb14-rwa` explicitly.
- GitHub: `nb14rwa-rv/rwa-community-app`. Use `--repo` explicitly for `gh`.
- If a task seems to need any other project's resource, stop and tell Vinay; do not "just check" it.
- Enforced by `.claude/hooks/scope-guard.mjs` (PreToolUse). If you change an identifier above, change it there too.

## Rules
- Never commit resident data, CSV/XLSX files (the one exception is the synthetic files under `scripts/fixtures/`), `seed-data/`, `.env*` or the Supabase service_role key.
- Any new table gets RLS in the same migration, plus a line in `supabase/tests/rls-smoke.sql`.
- Any new table also needs an explicit `grant ... to authenticated` in the same migration. This Supabase project gives `anon` and `authenticated` no table privileges by default, so without it the app gets "permission denied" whatever the RLS says. Never grant table privileges to `anon`. `rls-admin.sql` fails if a public table lacks the grant.
- Anything public goes through a `SECURITY DEFINER` function with `revoke execute ... from public, anon, authenticated` then an explicit `grant execute ... to anon` on that one function, and a test in `rls-smoke.sql` proving it returns nothing beyond its contract.
- Apply every migration in `supabase/migrations/` in filename order, and name the file with the version Supabase records when it is applied.

## Commands
- Web: `cd web && npm install && npm run dev` (needs `web/.env.local`, see `.env.example`). `npm run build`, `npm run lint`, `cd web && npm test` (node:test on `web/src/lib/*.test.ts`).
- Deploy: from `main` after merging, `node scripts/deploy.mjs` (or `cd web && npm run deploy`). It refuses unless on main, clean, equal to origin/main, tests and build pass, and wrangler is the RWA account; then it deploys to `nb14-rwa` and confirms the live site serves the new build. `--check` runs the checks only. Installed copies update themselves (see `web/src/lib/updates.ts`).
- DB test: `bash scripts/db-test.sh` (scratch Postgres in Docker, all migrations, both RLS tests; `--keep` skips the RLS tests and leaves the migrated container running). See `supabase/tests/README.md`.
- Seed: `python scripts/export-roll.py <roll.xlsx> seed-data`, `python scripts/export-sites.py <site_list.xlsx> seed-data`, then `node scripts/build-seed.mjs seed-data/houses.csv seed-data/people.csv seed-data/sites.csv` (writes `seed.sql` and a counts-only `seed-report.txt`; no invite codes). Tests: `node --test scripts/*.test.mjs`.
- Fee register import: `python scripts/export-fees-register.py <site_wise_list.xlsx> seed-data`, then `node scripts/build-fees-import.mjs seed-data/fees-register.csv seed-data/memberships.csv` (writes a gitignored SQL import and a counts-only report).
