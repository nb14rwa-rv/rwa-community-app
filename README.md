# RWA Community App

A free, open-source progressive web app (PWA) for the Nagarabhavi 2nd Stage 14th Block Residents' Welfare Association.

It covers the house register, resident onboarding and verification, membership fees, notices and complaints. The executive committee are the admins, and residents are the end users.

- Frontend: React and Vite, installable as a PWA
- Backend: Supabase (Postgres, auth, row-level security)
- Login: Google sign-in, then a voter-ID link to your entry on the voters' roll (committee approval is the fallback). The invite-code claim still exists in the database, but the seed no longer creates codes, so until the linking work lands the existing claim screen cannot onboard residents.

**Never commit resident data or secrets to this repository.** Seed files with resident data stay on the maintainer's machine.

Licence: MIT

## Setup

### 1. Supabase
1. Create a project under the RWA's Google account, in the Mumbai region (ap-south-1).
2. In the SQL editor, run every file in `supabase/migrations/` in filename order. Later files change earlier ones (grants, roles, policies), so don't skip any.
3. Under Authentication > Providers, enable Google. Create the OAuth client in Google Cloud under the RWA account and add your site URL as a redirect.
4. Bootstrap the first admin. Sign in once through the app, then run this in the SQL editor:
   ```sql
   insert into committee_roles (user_id, role, term_start, term_end, approved_by, approved_at)
   select id, 'secretary', '2026-01-01', '2027-12-31', id, now() from auth.users where email = 'secretary@example.com';
   ```
   After this, new admins are proposed by one admin and approved by a different one.

### 2. Seed data (maintainer's machine only)
```sh
python scripts/export-roll.py <roll.xlsx> seed-data
python scripts/export-sites.py <site_list.xlsx> seed-data
node scripts/build-seed.mjs seed-data/houses.csv seed-data/people.csv seed-data/sites.csv
```
This writes `seed-data/seed.sql`, which you run once in the SQL editor, and a counts-only `seed-data/seed-report.txt`. The seed creates no invite codes. `seed-data/` is git-ignored. Keep it that way.

### 3. Web app
```sh
cd web
cp .env.example .env.local   # fill in the project URL and anon key
npm install
npm run dev
```
To deploy, use Cloudflare Pages (or Netlify) on its free subdomain, with build command `npm run build`, output `dist` and root `web`.

### Tests
See `supabase/tests/README.md` for the schema and row-level security smoke test.
