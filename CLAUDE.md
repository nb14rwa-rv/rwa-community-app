# Notes for Claude Code

This repo is the RWA community app for Nagarabhavi 2nd Stage 14th Block. Vinay is the sole builder and maintainer.

## Decisions already made (don't re-litigate)
- Zero budget and open source (MIT). It runs on free tiers only: Supabase free, Cloudflare Pages/Netlify free subdomain, GitHub Actions.
- Browser PWA, React + Vite. No native app.
- Login is Google sign-in (identity) plus a per-house invite code (house claim). No SMS, no payment gateway.
- Payments are UPI links/QR to the RWA bank account, with a note like `RWA-91A-O-2026` (O = owner, T = tenant). The treasurer matches against the bank statement CSV. Cash needs a receipt photo.
- Fees are per member, not per plot. There is a one-time membership fee (life members) and a yearly subscription (life members and tenants), each Rs 500 before 2026 and Rs 1000 from 2026. On a rented house, both the owner and the tenant pay the subscription. Vacant sites (82) are not charged.
- Residents see only paid or unpaid, never amounts. Don't show unpaid status in the directory.
- Only life members vote at the AGM. Tenants are RWA members but don't vote. When a plot is sold, life membership ends and the new owner re-registers.
- Voter roll data (name, age, gender, relative) is imported. Age, gender and relatives are visible only to the person, their household and admins. The directory shows only name and house number, plus phone if the person opts in.
- No visitor management (not gated). Reminders go out manually in the WhatsApp group (373 members, about one per house), sent by Vinay. The app drafts the text.
- Committee roles are term-bound, and a new admin needs a second admin's approval.

## Rules
- Never commit resident data, CSV/XLSX files, `seed-data/`, `.env*` or the Supabase service_role key.
- Any new table gets RLS in the same migration, plus a line in `supabase/tests/rls-smoke.sql`.
- Any new table also needs an explicit `grant ... to authenticated` in the same migration. This Supabase project gives `anon` and `authenticated` no table privileges by default, so without it the app gets "permission denied" whatever the RLS says. Never grant table privileges to `anon`. `rls-admin.sql` fails if a public table lacks the grant.
- Apply every migration in `supabase/migrations/` in filename order, and name the file with the version Supabase records when it is applied.

## Commands
- Web: `cd web && npm install && npm run dev` (needs `web/.env.local`, see `.env.example`). `npm run build`, `npm run lint`.
- DB test: see `supabase/tests/README.md`.
- Seed: `node scripts/build-seed.mjs houses.csv people.csv seed-data`.
