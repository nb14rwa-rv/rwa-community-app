# Collect and Refresh Mobile Numbers Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Prompt (never force) residents and admins to add and re-confirm mobile numbers: an optional field on payment/donation forms, a Home banner, and an admin "No mobile" filter.

**Architecture:** One migration adds two `people` columns and four SECURITY DEFINER functions (`phone_status`, `my_phone_prompt`, `confirm_member_phone`, `snooze_phone_prompt`) and makes `set_member_phone` stamp the confirmed date. The web side adds a pure helper (`mobileField.ts`), a hook, a shared `MobileField` input used by three forms, a Home banner, and an admin filter. Writes reuse `set_member_phone`.

**Tech Stack:** React + Vite + TypeScript, Supabase (Postgres, RPC), node:test for `web/src/lib/*.test.ts`, `bash scripts/db-test.sh` for SQL.

**Spec:** `docs/superpowers/specs/2026-12-19-collect-mobile-numbers-design.md`

## Global Constraints

- Mobile is optional everywhere: a bad or missing number never blocks a payment, donation or sign-in.
- "Has a number" = any `person_phones` row (imported ones included) or a non-null legacy `people.phone`.
- Each person with a number is asked "Is this still correct?" once (`phone_confirmed_at` null), then every 6 months (`now() - interval '6 months'`). "Not now" hides the Home banner for 30 days (`phone_snoozed_until`), stored on the server, not in the browser.
- Visibility unchanged: a full number goes only to the person themself or an admin; a same-door resident gets the last 4 digits only. No new Directory exposure.
- Numbers are sent to the server as 10 digits (`normalizeMobile` in `web/src/lib/phone.ts`); the audit row keeps the last four digits only (existing `set_member_phone` behaviour).
- Any new function: `revoke execute ... from public, anon` then `grant execute ... to authenticated`; no table privileges to `anon`.
- Files in `web/src/lib/no-persistence.test.ts` must not use `localStorage`, `sessionStorage`, `indexedDB`, `caches.` or the word `voter`. Add the new files to that list.
- Lib files that run under `node --experimental-strip-types` import siblings with a `.ts` extension and must not import `supabase.ts` (it needs Vite env). Network code lives in a separate file.
- Migration file is named with the version Supabase records when applied. Applying to the live project (`kdkdwvyqowxfpwpqpwxi`, pass `project_id` explicitly) needs Vinay's go-ahead first.
- Commit message ends with the two attribution lines from the session reminder (`Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` and the `Claude-Session:` line).

## Review Focus

- Typed number written as `+91 98765-43210` or `09876543210`: saved as `9876543210` (Task 2 test).
- Resident paying for a person on their door who has already signed in: server refuses edits, so the field must not appear (`can_edit` false; Task 1 and Task 2 tests).
- Same-door resident sees only `last4`, never the full number; leaving the box empty must never erase or overwrite it (Task 1 and Task 2 tests).
- Payment saves but the phone save fails: the user sees a note and a Continue button, and the payment is not submitted twice (Task 3, manual check).
- Person with a number, confirmed less than 6 months ago, or snoozed, gets no banner; a signed-in user with no person row (e.g. admin-only account) gets no banner; removing the only number clears `phone_confirmed_at` (Task 1 tests).

---

## File Structure

- Create `supabase/migrations/20261219120000_collect_mobile_numbers.sql`: columns and functions (rename the file after applying).
- Modify `supabase/tests/rls-smoke.sql` (or `rls-admin.sql` for admin cases): coverage for the new functions and columns.
- Create `web/src/lib/mobileField.ts` (+ `mobileField.test.ts`): pure types and `resolvePhoneEntry`.
- Create `web/src/lib/memberPhone.ts`: `phoneNote` (network, uses supabase).
- Create `web/src/lib/useMemberPhone.ts`: `useMobileInput` hook.
- Create `web/src/components/MobileField.tsx`: the shared optional input.
- Modify `web/src/pages/RecordPayment.tsx`, `ClaimPaid.tsx`, `DonationForm.tsx`: add the field.
- Create `web/src/pages/PhonePrompt.tsx`; modify `web/src/pages/Home.tsx`.
- Modify `web/src/lib/directoryFilter.ts` (+ test), `web/src/components/FilterSheet.tsx`, `web/src/pages/Directory.tsx`.
- Modify `web/src/pages/DirectoryVisibility.tsx`, `web/src/pages/Privacy.tsx`, `CLAUDE.md`, `web/src/lib/no-persistence.test.ts`.

Not separate tasks (decided): the "first sign-in after redeeming an invite" prompt is the Home banner, because a redeemed user lands on Home with no number and no snooze. The member Edit form (`MemberActions.tsx`) is left as is.

---

### Task 1: Database: columns, functions, tests

**Files:**
- Create: `supabase/migrations/20261219120000_collect_mobile_numbers.sql`
- Modify: `supabase/tests/rls-smoke.sql`, `supabase/tests/rls-admin.sql` (read both and follow the style already used for `set_member_phone` and `admin_demographics`)

**Interfaces:**
- Produces (SQL):
  - `people.phone_confirmed_at timestamptz`, `people.phone_snoozed_until timestamptz` (no `update` grant to `authenticated` on either; check how `people` column grants are written in earlier migrations, e.g. the date-of-birth one, and keep these out).
  - `phone_status(p_person_id uuid) returns table (has_number boolean, number text, last4 text, confirmed_at timestamptz, can_edit boolean)`
  - `my_phone_prompt() returns table (person_id uuid, kind text, number text)` where `kind` is `'add'` or `'confirm'`; zero rows when nothing to ask.
  - `confirm_member_phone(p_person_id uuid) returns void`
  - `snooze_phone_prompt() returns void`
  - `set_member_phone(uuid, text)` replaced (same signature) to also set `phone_confirmed_at = now()` on a non-empty number, and `null` when the number is removed.

- [ ] **Step 1: Write failing SQL tests** in the smoke/admin test files, using the existing helpers for acting as a resident, an admin and an unauthenticated user. Cases (names are suggestions):
  - `phone_status`: admin gets full `number`; the person themself gets full `number`; a same-door resident gets `number` null and `last4` set; a resident of another door gets an exception; `has_number` is true for a person with only an imported `person_phones` row with `share_with_household = false`, and for a person with only legacy `people.phone`; `can_edit` is false for a same-door resident when the target person has `user_id` set and is not themself, true for an admin.
  - Number choice for prefill: a household-shared mobile row beats an older imported row; with no shared row the most recently updated row wins; legacy `people.phone` is the last resort.
  - `my_phone_prompt`: no number, not snoozed → `'add'`; number with `phone_confirmed_at` null → `'confirm'` with the number; number confirmed 5 months ago → no row; confirmed 7 months ago → `'confirm'`; snoozed (`phone_snoozed_until` in the future) → no row for both kinds; user with no `people` row → no row; anonymous caller → permission error.
  - `confirm_member_phone`: stamps `phone_confirmed_at`; raises `no number on file` when none; same permission rule as `set_member_phone` (other door refused; signed-in person on the door refused for a neighbour).
  - `snooze_phone_prompt`: sets `phone_snoozed_until` about 30 days ahead for the caller's own person only; a caller with no person row raises.
  - `set_member_phone`: non-empty number stamps `phone_confirmed_at`; empty number removes the shared row and nulls `phone_confirmed_at`; imported rows are still kept (existing behaviour).
  - A resident cannot `update people set phone_confirmed_at = ...` or `phone_snoozed_until = ...` directly.
- [ ] **Step 2: Run to verify failure.** Run: `bash scripts/db-test.sh` (Docker). Expected: FAIL (functions and columns missing).
- [ ] **Step 3: Write the migration.** Add the two columns. Define the four functions as `security definer set search_path = public`, each with `revoke execute ... from public, anon` and `grant execute ... to authenticated`. Permission rule for `phone_status`/`confirm_member_phone`: admin, or person's `house_no in (select my_house_nos())`; for editing also the rule from `set_member_phone` (a person with `user_id` set is editable only by themself or an admin). Copy the current `set_member_phone` body from `20261215110521_set_member_phone.sql` and add the `phone_confirmed_at` updates. Audit with `log_action` (`member_phone_confirmed`, `member_phone_snoozed`; last four digits only, never the full number).
- [ ] **Step 4: Run again.** Run: `bash scripts/db-test.sh`. Expected: PASS for both RLS files.
- [ ] **Step 5: Ask Vinay for go-ahead, then apply** the migration to project `kdkdwvyqowxfpwpqpwxi` with `mcp__supabase__apply_migration` (explicit `project_id`), read the version it records with `list_migrations`, and rename the file to `<recorded version>_collect_mobile_numbers.sql`.
- [ ] **Step 6: Commit** the migration and test files.

---

### Task 2: Pure phone-entry helper

**Files:**
- Create: `web/src/lib/mobileField.ts`, `web/src/lib/mobileField.test.ts`
- Modify: `web/src/lib/no-persistence.test.ts` (add `'src/lib/mobileField.ts'`; later tasks add the other new files they create)

**Interfaces:**
- Consumes: `normalizeMobile(s: string): string | null` from `./phone.ts`.
- Produces:
  - `type PhoneInfo = { has_number: boolean; number: string | null; last4: string | null; confirmed_at: string | null; can_edit: boolean }`
  - `type PhoneEntry = { kind: 'skip' } | { kind: 'save'; mobile: string } | { kind: 'invalid' }`
  - `resolvePhoneEntry(info: PhoneInfo | null, typed: string): PhoneEntry`
  - `INVALID_MOBILE_NOTE: string` = `'The mobile number was not saved: enter 10 digits starting with 6, 7, 8 or 9.'`

- [ ] **Step 1: Write the failing tests** in `mobileField.test.ts` (import with `.ts`), asserting `resolvePhoneEntry`:
  - `(null, '9876543210')` → `{ kind: 'skip' }` (no info loaded, field hidden)
  - `(info with can_edit false, '9876543210')` → skip
  - `(info no number, '')` and `('   ')` → skip
  - `(info no number, '+91 98765-43210')` → `{ kind: 'save', mobile: '9876543210' }`; also `'09876543210'`
  - `(info number '9876543210', '9876543210')` → skip (unchanged)
  - `(info number '9876543210', '98765 43210')` → skip (same after normalising)
  - `(info number '9876543210', '9123456789')` → save `'9123456789'`
  - `(info number null, last4 '3210', '')` → skip (masked-only info never erases)
  - `(info no number, '12345')` and `('1234567890')` → `{ kind: 'invalid' }`
- [ ] **Step 2: Run.** Run: `cd web && npm test`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement** the types, constant and `resolvePhoneEntry` in `mobileField.ts`. Order: null info or `!can_edit` → skip; blank typed → skip; `normalizeMobile(typed)` null → invalid; equals `normalizeMobile(info.number ?? '')` → skip; else save.
- [ ] **Step 4: Run.** Run: `cd web && npm test`. Expected: PASS, including the no-persistence test for `mobileField.ts`.
- [ ] **Step 5: Commit.**

---

### Task 3: Shared field, hook, and the three forms

**Files:**
- Create: `web/src/lib/memberPhone.ts`, `web/src/lib/useMemberPhone.ts`, `web/src/components/MobileField.tsx`
- Modify: `web/src/pages/RecordPayment.tsx`, `web/src/pages/ClaimPaid.tsx`, `web/src/pages/DonationForm.tsx`

**Interfaces:**
- Consumes: `PhoneInfo`, `PhoneEntry`, `resolvePhoneEntry`, `INVALID_MOBILE_NOTE` (Task 2); RPCs `phone_status`, `set_member_phone` (Task 1).
- Produces:
  - `phoneNote(personId: string, entry: PhoneEntry): Promise<string | null>` in `memberPhone.ts`: skip → null; invalid → `INVALID_MOBILE_NOTE`; save → `set_member_phone` then null, or `The mobile number was not saved: ${error.message}`.
  - `useMobileInput(personId: string | null): { info: PhoneInfo | null; mobile: string; setMobile: (v: string) => void }` in `useMemberPhone.ts`: calls `phone_status` once per person id (null id → `info` null, no call); an RPC error leaves `info` null; sets `mobile` to `info.number` when it arrives, only if the user has not typed yet.
  - `<MobileField info={PhoneInfo | null} value={string} onChange={(v: string) => void} />`: renders nothing when `info` is null or `!info.can_edit`. Otherwise a `type="tel"` input labelled "Mobile number (optional)" with `autoComplete="tel-national"`; hint text: with `info.number` "From our records. Change it if it is wrong."; with only `last4` `We have a number ending ${last4}. Type a new one to replace it.`; with none "For committee calls and WhatsApp."

- [ ] **Step 1: Implement** the three new files per the interfaces above, and add `'src/lib/memberPhone.ts'`, `'src/lib/useMemberPhone.ts'` and `'src/components/MobileField.tsx'` to the list in `web/src/lib/no-persistence.test.ts`.
- [ ] **Step 2: Wire the three forms.** Each calls `useMobileInput(personId)`, renders `<MobileField>` just above the buttons, and on submit computes `resolvePhoneEntry(info, mobile)` before the main RPC. After the main RPC succeeds (existing `err` check unchanged), `const note = await phoneNote(personId, entry)`; if `note` is non-null, store it in state and render a `role="status"` paragraph with the note plus a "Continue" button that calls `onDone()`, instead of calling `onDone()` immediately; otherwise `onDone()` as today. `DonationForm`: only when `personId` is not null (pass `null` to the hook otherwise). The payment RPC must never be called twice: Continue only calls `onDone`.
- [ ] **Step 3: Verify.** Run: `cd web && npm run lint && npm test && npm run build`. Expected: all pass.
- [ ] **Step 4: Manual check** with `npm run dev` against the live project (read-only except the payment you record; ask Vinay which door to use). Check: admin ₹ flow prefills an existing number; a door with no number shows the empty field; typing `12345` still saves the payment and shows the note with Continue; a same-door resident sees the "ending ####" hint and an empty box; a signed-in neighbour's field is hidden.
- [ ] **Step 5: Commit.**

---

### Task 4: Home banner

**Files:**
- Create: `web/src/pages/PhonePrompt.tsx`
- Modify: `web/src/pages/Home.tsx` (render `<PhonePrompt />` after `<ClaimsAlert>`), `web/src/index.css` or the page's existing css file for minimal styling following the existing `card surface` pattern

**Interfaces:**
- Consumes: RPCs `my_phone_prompt`, `confirm_member_phone`, `set_member_phone`, `snooze_phone_prompt`; `normalizeMobile`.
- Produces: `<PhonePrompt />` (no props); renders nothing when `my_phone_prompt` returns no row or the call fails.

- [ ] **Step 1: Implement** (and add `'src/pages/PhonePrompt.tsx'` to the `no-persistence.test.ts` list). Kind `add`: heading "Add your mobile number", one line "Optional. The committee uses it for calls and WhatsApp.", `type="tel"` input, buttons Save and "Not now". Kind `confirm`: "Is {number} still correct?" with buttons "Yes, it's correct" (`confirm_member_phone`), "Change it" (reveals the input; Save calls `set_member_phone`) and "Not now" (`snooze_phone_prompt`). An invalid number shows an inline error and nothing is saved. Success hides the banner with a short "Thanks" status. All errors shown inline with the existing `error form-error` markup.
- [ ] **Step 2: Verify.** Run: `cd web && npm run lint && npm test && npm run build`. Expected: pass.
- [ ] **Step 3: Manual check** as a resident with no number, with an unconfirmed imported number, and after "Not now" (banner gone on reload).
- [ ] **Step 4: Commit.**

---

### Task 5: Admin "No mobile" filter

**Files:**
- Modify: `web/src/lib/directoryFilter.ts`, `web/src/lib/directoryFilter.test.ts`, `web/src/components/FilterSheet.tsx`, `web/src/pages/Directory.tsx`

**Interfaces:**
- Produces: `DirPerson.hasMobile?: boolean`; `Filters.noMobile: boolean` (`EMPTY_FILTERS.noMobile = false`); `activeGroups` counts it as one group when true; `applyFilters` with `noMobile` keeps only people whose `hasMobile === false` (undefined never matches).

- [ ] **Step 1: Write failing tests** in `directoryFilter.test.ts`: `noMobile` keeps only `hasMobile: false`; leaves out `true` and `undefined`; combines with another filter (AND); `activeGroups` counts it once; `EMPTY_FILTERS` still imposes nothing.
- [ ] **Step 2: Run.** Run: `cd web && npm test`. Expected: FAIL.
- [ ] **Step 3: Implement** the filter logic. In `Directory.tsx` admin `load`, also select `id` from `people` and fetch `person_phones` with `.select('person_id')` (admin RLS allows it) in parallel; `hasMobile = Boolean(p.phone) || ids.has(p.id)`. In `FilterSheet.tsx` add an admin-only fieldset "Mobile" with one chip "No mobile on file" toggling `draft.noMobile`.
- [ ] **Step 4: Run.** Run: `cd web && npm run lint && npm test && npm run build`. Expected: pass.
- [ ] **Step 5: Commit.**

---

### Task 6: Copy, privacy and the decision record

**Files:**
- Modify: `web/src/pages/DirectoryVisibility.tsx`, `web/src/pages/Privacy.tsx`, `CLAUDE.md`

- [ ] **Step 1: DirectoryVisibility.** When `!hasPhone` and the person is listed, show a muted line under the switches: "Add a mobile number (Edit details) if you want it shown here." Keep the existing switch behaviour.
- [ ] **Step 2: Privacy.** Add one sentence: a mobile number is optional, is used only by the committee for calls and WhatsApp about the association, and is shown to others only if the person turns on "Show phone number". Place it near the existing line about the directory.
- [ ] **Step 3: CLAUDE.md.** Add a "Mobile numbers (decided 2026-12-19, see `docs/superpowers/specs/2026-12-19-collect-mobile-numbers-design.md`)" bullet to "Decisions already made", summarising: optional everywhere, imported numbers count as on file with one confirm then every 6 months, Home banner with 30-day "Not now" kept on the server, optional field on payment/claim/donation forms, admin "No mobile" filter.
- [ ] **Step 4: Verify.** Run: `cd web && npm run lint && npm test && npm run build`. Expected: pass.
- [ ] **Step 5: Commit.** Deploy is a separate step Vinay triggers (`node scripts/deploy.mjs` from `main` after merge).
