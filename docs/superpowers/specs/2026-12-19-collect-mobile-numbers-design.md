# Collect and refresh mobile numbers (decided 2026-12-19)

Status: approved by Vinay in conversation (design stated 2026-12-19; imported numbers count as available, confirm once).

## Intent
Reach every household by call or WhatsApp, not only the 373 people in the group. Today a number is collected only when someone is invited, added or edited, and nothing prompts anyone to add or refresh it. A mobile number stays optional; we prompt, never block.

## Goals
- Payment forms (admin and resident) offer an optional mobile field, prefilled when the payer has a number.
- Residents are nudged on Home to add a number, or to confirm the one on file.
- Admins can find people with no number.

## Non-goals / anti-goals
- Never mandatory. A bad or missing number never blocks a payment, donation or sign-in.
- No SMS/OTP verification, no new personal fields, no number shown to anyone new. Visibility stays as today (person, household, admins; Directory only by the existing `show_phone` opt-in).
- No nagging: a resident with no number can dismiss the banner ("Not now") for 30 days.

## Rules
- "Has a number" = any `person_phones` row, imported ones included (decided: imported numbers count as available).
- Every person with a number is asked once, "Is this still correct?", because imported numbers may be old. After that, again every 6 months. Needs a confirmed-on date (`people.phone_confirmed_at`, null = never confirmed); saving or confirming a number stamps it.
- Writes go through `set_member_phone` (existing rules: admin, or same door; a signed-in person only by themselves or an admin) plus one new confirm function. The audit row keeps the last four digits only.

## Surfaces
1. Admin ₹ quick flow and the door page's record-payment form: mobile field, prefilled from `household_detail`, else empty with "Add mobile (optional)". Saved after the payment succeeds; an invalid number blocks only the phone (the payment still saves, with a note).
2. Resident "I've paid" form: same field.
3. Donation form (when the donor is a person on the roll): same field.
4. Resident Home: banner "Add your mobile number" (no number) or "Is 98xxxxxx21 still correct?" (never confirmed, or older than 6 months).
5. First sign-in after redeeming an invite: ask once.
6. Directory visibility screen: the "show my phone" switch explains it needs a number and links to add one.
7. Admin Directory: "No mobile" filter in the existing filter sheet (admin only).
8. Privacy page: one line on what the number is for (committee communication only).

## Approaches considered
- A (chosen): a field in each form plus a Home banner and an admin filter, on the existing `set_member_phone`. Smallest change; reuses the validation and audit already there.
- B: a single "complete your profile" interstitial after sign-in. Rejected: blocks the page, hits only signed-in people, and feels mandatory.
- C: a separate phone-verification flow. Rejected: needs SMS, which breaks the zero-budget rule.

## Left to the plan
- Confirm `household_detail` exposes enough phone info to prefill for admins and residents (phones is `text[]`; imported rows vs household-shared row).
- Where the 30-day "Not now" state lives (check `web/src/lib/no-persistence.test.ts` before using local storage).
- Migration, RLS/grant lines and `rls-smoke.sql` coverage for the new column and function.
- Add this decision to the "Decisions already made" list in `CLAUDE.md`.
