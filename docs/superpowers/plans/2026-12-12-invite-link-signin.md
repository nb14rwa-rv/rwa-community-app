# Invite-link sign-in Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An admin issues a single-use invite per person (WhatsApp link or event QR); the resident redeems it and is linked via Google or "just this phone", and only admins can write to the database (redeeming is the one exception).

**Architecture:** Two SQL migrations (write lockdown, then invites), tested in the scratch-Postgres harness. A public `/join` page previews the invite and redeems it after either Google or anonymous (Turnstile-protected) sign-in. Admin screen gets invite controls. Dashboard auth settings (anonymous sign-in, manual linking, captcha) are switched on last, by the maintainer.

**Tech Stack:** Supabase Postgres (RLS, `SECURITY DEFINER` functions), React + Vite + TypeScript, `@supabase/supabase-js`, `qrcode` (already a dependency), Cloudflare Turnstile, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-12-invite-link-signin-design.md`

## Global Constraints

- Free tiers only; no SMS, no OTP, no paid service.
- Every new table: RLS in the same migration, `grant ... to authenticated` in the same migration, never a table grant to `anon`, a line in `supabase/tests/rls-smoke.sql`.
- Anything callable by `anon`: `SECURITY DEFINER`, `revoke execute ... from public, anon, authenticated`, then an explicit `grant execute ... to anon` on that function only, plus a test proving it returns nothing beyond its contract.
- Only admins write to the database. The one exception is `redeem_invite`.
- Voter IDs, phones, age, gender, relatives, full surname are never returned by any invite function except to admins.
- Token: 128 random bits, base64url, stored only as sha256 hex, carried in the URL fragment (`/join#<token>`).
- Expiry: `link` 7 days, `qr` 15 minutes. At most one live invite per person.
- `redeem_invite` never sets `is_primary_contact`.
- Supabase project ref `kdkdwvyqowxfpwpqpwxi` is passed explicitly as `project_id` on every Supabase MCP call. Cloudflare Pages project `nb14-rwa`. GitHub repo `nb14rwa-rv/rwa-community-app`.
- Migration files are named with the version Supabase records when applied, and applied in filename order.
- Never commit resident data, `.env*`, or the service_role key.

## Review Focus

1. An unlinked anonymous session reading `houses`, `committee_roles`, `notices` (their policies are `using (true)`): decide per table whether that exposure is acceptable before anonymous sign-in is enabled. Test pins current behaviour. (Task 1)
2. Two people redeeming the same forwarded link at once: exactly one wins. (Task 2)
3. A phone already linked to person A opening person B's invite: refused, A unchanged. (Task 2)
4. A token pasted from WhatsApp with trailing spaces, punctuation or a full URL: parsed or rejected cleanly, never crashes. (Task 3)
5. Admin unlinks a person, then reissues: old anonymous session is left authenticated but sees nothing, new redeem works. (Task 2)

---

### Task 1: Write lockdown migration

**Files:**
- Create: `supabase/migrations/<applied-version>_admin_only_writes.sql`
- Modify: `supabase/tests/rls-smoke.sql`, `supabase/tests/rls-admin.sql`

**Interfaces:**
- Produces: a database where `authenticated` non-admins can run no insert, update or delete on any public table and no state-changing function except (after Task 2) `redeem_invite`. `claim_house` still exists but is executable only by the table owner.

- [ ] **Step 1: Audit.** Query `information_schema.role_table_grants` (grantee `authenticated`, privilege in insert/update/delete) and `pg_proc` (`prosecdef`, executable by `authenticated`) on a scratch DB with all migrations applied (`bash scripts/db-test.sh --keep`). Record the list at the top of the migration as a comment. Every entry must be admin-gated or listed in the migration as an intentional exception. Expected known items: `people_update_self` + column update grant on `people`, `claim_house`, `approve_claim`/`reject_claim` primary-contact path.
- [ ] **Step 2: Write failing tests** in `rls-admin.sql` (new section "write lockdown"), using the existing `t.denied` helper, as a linked non-admin resident and as an unlinked user: `update people set phone = '1' where user_id = auth.uid()` is denied `42501`; `select claim_house('T1','AAAA1111','owner','x')` is denied `42501`; a resident who is the primary contact calling `approve_claim` on a tenant claim is denied `P0001` "not allowed"; `insert into notices` denied; `insert into house_claims` denied. Run `bash scripts/db-test.sh`; expect these to FAIL.
- [ ] **Step 3: Write the migration.** `drop policy people_update_self on people`; `revoke update on people from authenticated` (re-grant nothing: `people_admin` policy needs table-level `update` for admins, so re-grant `update` on `people` to `authenticated` without column list and rely on the `people_admin` policy, then confirm a non-admin is blocked by RLS, not by grant); `revoke execute on function claim_house(text, text, household_role, text, text) from authenticated`; `create or replace function approve_claim` and `reject_claim` with the `is_admin()` check only (remove the primary-contact branch, keep all other logic and the audit calls unchanged).
- [ ] **Step 4: Update existing tests** that rely on resident writes. Every `claim_house(...)` call in `rls-smoke.sql` and `rls-admin.sql` runs as the table owner instead: wrap each in `reset role; ...; set role authenticated;` (the `request.jwt.claim.sub` setting survives `reset role`, so `auth.uid()` still resolves). Change the "primary contact approves tenant" and "resident sets show_phone" expectations to "denied". Delete the `anon cannot call claim_house` line only if the `authenticated`-denied line from Step 2 covers it; keep the anon one.
- [ ] **Step 5: Add the unlinked-user check** to `rls-smoke.sql`: sign in as a user with no `people` row and print counts for `people`, `house_claims`, `fee_charges`, `payments`, `household_memberships`, `person_phones`, `person_identifiers` (expect 0) and for `houses`, `committee_roles`, `notices` (record the actual counts as Review Focus 1; raise it with the maintainer if non-trivial).
- [ ] **Step 6: Run** `bash scripts/db-test.sh`. Expected: `DB TESTS PASSED`, and `ALL ADMIN-PATH CHECKS PASSED`.
- [ ] **Step 7: Apply** via `mcp__supabase__apply_migration` with `project_id: kdkdwvyqowxfpwpqpwxi`, then rename the file to the recorded version (`mcp__supabase__list_migrations`).
- [ ] **Step 8: Commit** `git add supabase && git commit -m "feat: admin-only writes, drop resident write paths"`.

---

### Task 2: Invites migration

**Files:**
- Create: `supabase/migrations/<applied-version>_person_invites.sql`
- Modify: `supabase/tests/rls-smoke.sql`, `supabase/tests/rls-admin.sql`

**Interfaces:**
- Produces (all `SECURITY DEFINER`, `set search_path = public, extensions`):
  - `issue_invite(p_person_id uuid, p_channel text, p_role household_role default null) returns text` (raw token; admin only; `p_channel` in `'link'|'qr'`; errors if person already linked, or has no current membership and `p_role` is null).
  - `invite_preview(p_token text) returns table(first_name text, surname_initial text, house_no text)` (`anon` and `authenticated`; zero rows for any invalid token).
  - `redeem_invite(p_token text) returns boolean` (`authenticated` only).
  - `revoke_invite(p_invite_id uuid) returns void` (admin).
  - `unlink_person(p_person_id uuid) returns void` (admin).
  - `list_person_invites(p_house_no text default null) returns table(person_id uuid, full_name text, house_no text, invite_id uuid, channel text, status text, expires_at timestamptz, redeemed_at timestamptz)`; `status` in `none|sent|redeemed|expired|revoked` (admin).
  - Table `person_invites(id, person_id, token_hash unique, channel, role, expires_at, issued_by, issued_at, redeemed_at, redeemed_by, revoked_at, revoked_by)`; unique partial index so only one live invite per person; admin-only RLS; `grant select to authenticated` only (writes happen inside the functions).

- [ ] **Step 1: Write failing tests** in `rls-admin.sql` using `t.ok`/`t.denied`:
  - `issue_invite` by a non-admin → `P0001` "not allowed"; by an admin for an already-linked person → error; with no membership and null role → error.
  - Issue returns a token; `invite_preview(token)` as `anon` returns exactly one row whose columns are only `first_name`, `surname_initial`, `house_no`; for a bad, expired (`update person_invites set expires_at = now() - interval '1 second'` as owner), revoked and redeemed token returns zero rows.
  - Expiry: a `qr` invite's `expires_at - issued_at` is 15 minutes, a `link` invite's is 7 days.
  - Re-issuing revokes the previous invite (old token previews zero rows).
  - `redeem_invite` as `anon` → `42501`; valid token as a resident session sets `people.user_id = auth.uid()`, `confirmed = true`, creates one verified membership with the invite's role, sets `is_primary_contact = false`, and a second redeem of the same token returns `false`.
  - A session already linked to person A redeeming person B's token returns `false` and B stays unlinked (Review Focus 3).
  - Two redeems of one token from two users: exactly one returns `true` (run sequentially in the harness; the `for update` lock is checked by reading the function body for it in a `t.ok` on `pg_get_functiondef`).
  - Failed redeem writes an `audit_log` row with action `invite_redeem_failed`; successful issue/redeem/revoke/unlink each write their own row (`invite_issued`, `invite_redeemed`, `invite_revoked`, `person_unlinked`), and the raw token appears in no `audit_log.detail`.
  - `unlink_person` by a non-admin is denied; by an admin clears `user_id`, keeps the membership, and a fresh invite then redeems (Review Focus 5); the old user then sees zero `people` rows.
  - Non-admin `select * from person_invites` returns 0 rows; `anon` has no table privilege on it.
  - Add the `person_invites` line to `rls-smoke.sql` ("visible to resident, expect 0").
- [ ] **Step 2: Run** `bash scripts/db-test.sh`; expect FAIL (functions missing).
- [ ] **Step 3: Implement the migration.** Token: `translate(encode(gen_random_bytes(16),'base64'), '+/=', '-_')`. Hash: `encode(digest(token,'sha256'),'hex')` (same convention as `house_invites`). Preview and redeem normalise input with `trim` first. `redeem_invite` selects the invite `for update`, treats expired/redeemed/revoked/unknown/already-linked-caller/already-linked-person all as `return false` plus an `invite_redeem_failed` audit row (reason in `detail`, never the token). Grants: `revoke execute ... from public, anon, authenticated` on each function, then grant `invite_preview` to `anon, authenticated`, `redeem_invite` to `authenticated`, the rest to `authenticated` (each rechecks `is_admin()` inside).
- [ ] **Step 4: Run** `bash scripts/db-test.sh`; expect both suites pass.
- [ ] **Step 5: Apply** via `mcp__supabase__apply_migration` (`project_id: kdkdwvyqowxfpwpqpwxi`); rename the file to the recorded version; run `mcp__supabase__get_advisors` (security) and fix anything it flags on the new objects.
- [ ] **Step 6: Commit** `git commit -m "feat: person invites, redeem and unlink"`.

---

### Task 3: Invite helpers (web lib)

**Files:**
- Create: `web/src/lib/invite.ts`, `web/src/lib/invite.test.ts`

**Interfaces:**
- Produces: `parseInviteToken(input: string): string | null`, `inviteUrl(origin: string, token: string): string`, `inviteMessage(o: { firstName: string; url: string; channel: 'link' | 'qr' }): string`, `expiryLabel(expiresAt: string, now?: Date): string`, `supportWhatsAppUrl(number: string | undefined, text: string): string | null`.

- [ ] **Step 1: Write failing tests** in `invite.test.ts`:
  - `parseInviteToken('#abc_DEF-123')` → `'abc_DEF-123'`; `parseInviteToken('  abc_DEF-123  ')` → same; `parseInviteToken('https://nb14-rwa.pages.dev/join#abc_DEF-123.')` → `'abc_DEF-123'` (trailing punctuation dropped); `''`, `'#'`, `'abc def'`, a 400-char string and `'<script>'` → `null`. Valid tokens are 20 to 24 chars of `[A-Za-z0-9_-]` after parsing; assert a 22-char token passes and a 5-char one is `null`.
  - `inviteUrl('https://nb14-rwa.pages.dev', 'T')` → `'https://nb14-rwa.pages.dev/join#T'`.
  - `inviteMessage` contains the first name, the url, and the words "single use"; the `qr` variant is not asked for (QR has no message): `inviteMessage({channel:'qr',...})` throws.
  - `supportWhatsAppUrl('+91 98765 43210', 'Hi')` → `'https://wa.me/919876543210?text=Hi'` (digits only, text URL-encoded, e.g. a space becomes `%20`); `undefined`, `''` and `'abc'` → `null`.
  - `expiryLabel` returns `'expires in 7 days'`, `'expires in 15 minutes'`, `'expired'` for past times.
- [ ] **Step 2: Run** `cd web && npm test`; expect FAIL.
- [ ] **Step 3: Implement** the four functions in `web/src/lib/invite.ts`.
- [ ] **Step 4: Run** `cd web && npm test && npm run lint`; expect PASS.
- [ ] **Step 5: Commit** `git commit -m "feat: invite link helpers"`.

---

### Task 4: `/join` page, anonymous sign-in, add-Google

**Files:**
- Create: `web/src/pages/Join.tsx`, `web/src/lib/turnstile.ts`
- Modify: `web/src/App.tsx` (add public `<Route path="/join" element={<main><Join /></main>} />` beside `/privacy`), `web/src/lib/supabase.ts`, `web/.env.example` (`VITE_TURNSTILE_SITE_KEY`), `web/src/pages/Privacy.tsx`

**Interfaces:**
- Consumes: Task 2 functions; Task 3 `parseInviteToken`.
- Produces: in `supabase.ts`: `signInAnonymously(captchaToken: string): Promise<void>` and `linkGoogle(): Promise<void>` (wraps `supabase.auth.linkIdentity({ provider: 'google' })`). In `turnstile.ts`: `getTurnstileToken(siteKey: string, container: HTMLElement): Promise<string>`.

- [ ] **Step 1: Failing test** (`web/src/lib/invite.test.ts` extended): `parseInviteToken(window-style hash '#TOKEN')` is the only thing `Join` uses to read the token; add one test that a hash with extra `&x=1` returns the token only. Run, expect FAIL, then make pass in Task 3's function.
- [ ] **Step 2: Implement `Join.tsx`.** Reads `location.hash` once, then clears it with `history.replaceState` so the token leaves the address bar and history. Calls `invite_preview`. No row → one generic message ("This link is no longer valid. Ask the committee for a new one."). Row → "Hi {first_name} {initial}., house {house_no}. Is this you?" with two buttons. Google: store the token in `sessionStorage` under one key, start `signInWithGoogle()`, and on return (when `useMe` has a session and the key is set) call `redeem_invite`, remove the key, then `me.refresh()`. This is the only `sessionStorage` use and is deleted on completion; check `web/src/lib/no-persistence.test.ts` and extend its allow-list for this one key if that test forbids it. "Just this phone": render the Turnstile widget, `signInAnonymously(token)`, then `redeem_invite`. A `false` result shows the same generic message. Use existing classes (`card surface`, `btn-icon press`, `error form-error`).
- [ ] **Step 3: Add** "Add Google to this account" to the signed-in "My household" page (`web/src/pages/Home.tsx`), shown only when `session.user.is_anonymous`, calling `linkGoogle()`, with the note that clearing browser data on this phone needs a new invite.
- [ ] **Step 4: Update `Privacy.tsx`** with two lines: residents' details are changed by the committee on request, and "just this phone" sign-in keeps you signed in on that phone only.
- [ ] **Step 5: Run** `cd web && npm run build && npm run lint && npm test`; expect clean.
- [ ] **Step 6: Commit** `git commit -m "feat: /join page with Google or phone-only sign-in"`.

---

### Task 4b: Minimal sign-in screen

**Files:**
- Modify: `web/src/pages/SignIn.tsx`, `web/src/theme.css` or the existing sign-in styles (find the `.signin` rules with Grep), `web/.env.example` (`VITE_SUPPORT_WHATSAPP`)

**Interfaces:**
- Consumes: `supportWhatsAppUrl` from Task 3; `signInWithGoogle` from `web/src/lib/supabase.ts`.

- [ ] **Step 1: Rewrite `SignIn.tsx`** so the screen holds only the logo, the app name as the heading, and two large tap-friendly buttons: "Sign in with Google" and "Need an invite? Contact support". Remove the description paragraphs, the "We use Google only..." line, the "No Google account?" line and the inline Privacy link. The Privacy link stays reachable through the existing signed-out `Footer` in `App.tsx`, which Google's OAuth review needs. The support button is an `<a>` to `supportWhatsAppUrl(import.meta.env.VITE_SUPPORT_WHATSAPP, 'Hi, I need my invite link for the NB 14th Block RWA app. House number: ')` and is hidden when that returns `null`. Buttons are at least 48px tall, full width up to a sensible max width, with the existing `btn-icon press` styling and the `Icon` set (`log-in`, `message-circle` if present in `iconData.ts`, otherwise the closest existing icon).
- [ ] **Step 2: Check accessibility.** The logo keeps its `alt`; the two buttons have visible text; focus order is Google then support. Run the existing audit tests with `cd web && npm test`; expect PASS.
- [ ] **Step 3: Visually verify** at phone width (375px) and desktop in the browser: nothing but logo, heading and the buttons, no scrolling on a phone.
- [ ] **Step 4: Run** `cd web && npm run build && npm run lint`; expect clean.
- [ ] **Step 5: Commit** `git commit -m "feat: minimal sign-in screen with contact-support button"`.

---

### Task 5: Admin invite controls and unlinked-user screen

**Files:**
- Create: `web/src/pages/InvitePanel.tsx`, `web/src/pages/NeedsInvite.tsx`
- Modify: `web/src/pages/Admin.tsx`, `web/src/App.tsx`, `web/src/lib/session.ts` (no change to `Me` shape unless needed), `web/src/pages/ClaimHouse.tsx` (delete the file and its import)

**Interfaces:**
- Consumes: Task 2 functions; Task 3 helpers; `qrcode` (`toDataURL`).
- Produces: `InvitePanel({ person }: { person: { id: string; full_name: string; house_no: string } })`, rendered per unlinked person in Admin; `NeedsInvite()` for signed-in users with no link and no admin role.

- [ ] **Step 1: Implement `InvitePanel`.** Buttons "WhatsApp link" and "Show QR". Calls `issue_invite`; if the error says a role is required, show a role select (owner, tenant, member) and retry. Link channel: shows the drafted `inviteMessage` in a read-only textarea with a Copy button (follow the existing copy-feedback pattern in `PayQr.tsx`). QR channel: render `inviteUrl` as a QR with `qrcode` in the browser only, plus a 15-minute countdown from `expiryLabel`; the token is never sent to any server other than Supabase. Status row from `list_person_invites` with Revoke and Reissue, and an Unlink button (calls `unlink_person`, with a confirm) for linked people.
- [ ] **Step 2: Wire into Admin.** Add a section "Invites" listing people by house with `list_person_invites`. Remove the claims-approval section's primary-contact wording if present (approval is admin-only now).
- [ ] **Step 3: `NeedsInvite`** replaces `ClaimHouse` at `/` for users who are neither verified nor admin: message "Ask the committee for your personal invite link. They can send it on WhatsApp or show you a QR code." and a Sign out button. Remove `ClaimHouse.tsx`.
- [ ] **Step 4: Run** `cd web && npm run build && npm run lint && npm test`; expect clean.
- [ ] **Step 5: Commit** `git commit -m "feat: admin invite panel and no-invite screen"`.

---

### Task 6: Turn it on and verify end to end

**Files:** none (settings and a manual run).

- [ ] **Step 1 (maintainer, dashboard):** In Supabase project `kdkdwvyqowxfpwpqpwxi` Auth settings: enable anonymous sign-ins, enable manual identity linking, enable Captcha protection with Cloudflare Turnstile (create the Turnstile widget in the RWA Cloudflare account; put the secret in Supabase and the site key in `web/.env.local` and the Cloudflare Pages `nb14-rwa` env as `VITE_TURNSTILE_SITE_KEY`). Do this only after Task 1's migration is applied and Review Focus 1 is settled. Report back when done.
- [ ] **Step 1b (maintainer):** Set `VITE_SUPPORT_WHATSAPP` to Vinay's support number in `web/.env.local` and in the Cloudflare Pages `nb14-rwa` environment variables. It is deliberately not written into any committed file (the repo is public; `.env.example` holds an empty placeholder). The value ends up in the built page, which is intended, since residents tap it.
- [ ] **Step 2:** Deploy with `npx wrangler pages deploy web/dist --project-name nb14-rwa` after `cd web && npm run build`.
- [ ] **Step 3: Verify in a browser** (Playwright MCP): as admin issue a link invite for a seed person; open it in a clean context; confirm the preview shows only first name, initial and door; choose "Just this phone"; confirm the person is linked and sees only their household; reopen the same link, expect the generic invalid message; check `audit_log` has `invite_issued` and `invite_redeemed`; confirm the anonymous user's PostgREST `insert` into `notices` and `update` on `people` are rejected.
- [ ] **Step 4: Verify a QR invite** the same way, and that an expired one (wait 15 minutes or edit `expires_at` as owner) shows the generic message.
- [ ] **Step 5: Report** results, including anything skipped, to the maintainer.

---

## Self-review notes

- Sign-in simplification (added after approval) is Task 4b; it is not in the spec doc yet and needs one line added there.
- Spec coverage: data (Task 2), functions (Task 2), screens (Tasks 4, 5), Supabase auth changes (Task 6), write policy (Task 1), edge cases (Tasks 2, 5), tests (Tasks 1, 2, 3), privacy-page update (Task 4). `unlink_person`, missing today, is added in Task 2.
- Spec correction made while planning: `redeem_invite` returns `boolean`, `invite_preview` has no `valid` column, and `unlink_person` is new (spec updated to match).
- Existing tests that call `claim_house` as a resident are rewritten in Task 1, not deleted.
