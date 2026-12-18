# "I've paid" payment claims (design, 2026-12-18)

## Why
A resident pays by UPI, the money leaves their bank, and the app still shows the subscription as due. The app has no bank feed (and cannot have one: zero budget, no gateway), so it cannot know. The resident has no way to say "I paid", and will ask on WhatsApp instead. First reported by a real user on 2026-12-18; every payer will hit it.

## Goals
- A resident can tell the app they paid, and sees "Awaiting confirmation" instead of "Due" until an admin confirms.
- Admins get a queue of claims and confirm each against the bank statement.
- The resident is told the committee confirms within 7 days, and is asked to also send their UPI receipt to the committee WhatsApp number +91 97313 44233.

## Non-goals / anti-goals
- A claim never changes dues, the green/red badge, or dashboard figures. Only an admin confirming does, through the existing payment recording rules.
- No receipt photo upload in the app (decision of 2026-12-12 stands). The receipt goes over WhatsApp, outside the app.
- No bank feed, gateway, SMS, or automatic matching.
- No claims for donations or cash (cash is already handed over in person against a paper receipt).
- No push notifications. The resident sees the status next time they open Home.

## Approaches considered
- **A. Claim with UPI reference, admin confirms (chosen).** Small typing cost for the resident; admins already need the reference; stops casual false claims.
- B. Tap-to-pay marks "initiated", no reference. Rejected: a tap is not a payment, a QR scanned from another phone is invisible, admins get maybes with nothing to check against.
- C. Wording only. Rejected as a fix, kept as part of A.

## Design
**Table `payment_claims`** (RLS and `grant ... to authenticated` in the same migration, line in `rls-smoke.sql`): `id`, `person_id` (whose subscription it is for), `claimed_by` (auth user), `amount`, `upi_ref`, `paid_on`, `status` (`pending` / `confirmed` / `rejected`), `reject_reason`, `payment_id` (set on confirm), `created_at`, `decided_by`, `decided_at`. Rows are never deleted. Writes only through functions; no direct insert/update policies.

**Functions**
- `submit_payment_claim(person, amount, upi_ref, paid_on)`: caller must be in that person's household (same access rule as paying for them) or an admin. The reference is free text (payments do not all follow one format): letters and digits, at least 6 characters, trimmed. The reference cannot already exist on a payment, a donation or another open claim (extends the existing "no reuse" rule). The person's pending claims in total cannot exceed what they owe. There is no limit on the number of claims (separate fees or instalments are legitimate); a rejected claim can be resubmitted.
- `confirm_payment_claim(claim, amount, paid_on)` (admin): records the payment with method UPI and the claim's reference using the same logic and checks as `record_payment`, in one transaction, then marks the claim confirmed and links `payment_id`. Admin may adjust amount and date before confirming.
- `reject_payment_claim(claim, reason)` (admin): reason required; dues return to "Due" and the resident sees the reason.
- Resident read: own household's claims only (through a function like `household_payment_claims`). Admin read: all.

**Resident screens (Home, under the pay QR/button)**
- Text near the pay button: "After paying, tap 'I've paid'. The committee confirms within 7 days. Please also send your UPI receipt to the RWA committee on WhatsApp +91 97313 44233."
- "I've paid" opens a small form: amount (prefilled with dues), UPI reference, payment date.
- After submit, the due line becomes "Awaiting confirmation, submitted 18 Dec. We confirm within 7 days." with a button that opens WhatsApp to the committee number with a prefilled message (door number, amount, reference) so they can attach the receipt screenshot.
- Rejected: shows the reason, dues show again, they can submit again.
- The committee number comes from the same single constant the WhatsApp button already uses; no new setting.

**Admin screens**
- New "Payment claims" section on the Admin page with a count of pending claims. Each shows person, door, amount, reference, date, age. Claims older than 7 days are highlighted.
- Confirm opens the record form with UPI, reference, amount and date prefilled. Reject asks for a reason.

## Constraints
- Free tier only; React + Vite PWA; migration filename must carry the version Supabase records.
- Public surface unchanged: nothing here is visible without sign-in.
- Rules in `CLAUDE.md` apply: RLS, explicit grant, test in `rls-smoke.sql`, `rls-admin.sql` must pass.

## Left to the builder
Exact table/column names and constraint shapes, how the pay panel is laid out on small phones, test cases (duplicate reference across payments/donations/claims, wrong-household submit, over-amount, confirm atomicity), and the exact WhatsApp prefill wording.

## Open calls I made (change if wrong)
- Pending claims together cannot exceed what the person owes.
- Reference is free text, at least 6 letters/digits; the admin checks the real value against the bank statement.
- 7-day figure is display text only; nothing auto-expires or auto-confirms.
