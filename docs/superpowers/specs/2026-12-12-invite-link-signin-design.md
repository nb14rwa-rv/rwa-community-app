# Invite-link sign-in: design

Status: approved by the maintainer 2026-12-12, with the admin-only write rule added below. Date: 2026-12-12.

## Intent and why

Residents have no recorded phone numbers, and OTP costs money, so the app cannot verify a phone. Google sign-in
works for people who have an account but is a barrier for those who don't. The maintainer's decision: an admin
issues an invite for one member card. The resident opens it (WhatsApp link, or a QR the admin shows at an event or
in person) and is linked to that person, signing in either with Google or "just this phone". The invite is the
proof of who they are. No SMS, no OTP, no paid service.

This is the first piece of a larger idea (card search by door/voter ID, login by voter ID or mobile number). That
larger idea was rejected as proposed: showing voter IDs on cards, and logging in with a phone number or voter ID
with no second factor, are shared passwords. Only invite-link enrolment is built now. It supersedes the typed
voter-ID path in `2026-12-10-people-data-and-linking-design.md` as the *primary* way to link; that path and its
fallback request stay as designed and are not part of this piece.

## Goals

- An admin can issue an invite for any person who has no account yet, and send it as a link or show it as a QR.
- Redeeming it links the signed-in identity to that person and creates their verified household membership.
- The resident chooses "Continue with Google" or "Just this phone" on the same page. Either way the same server
  function does the linking.
- "Just this phone" works with no account, no password and no OTP, and stays signed in on that phone.
- A "Just this phone" resident can later add Google to the same account without losing their data.
- Admins see each invite's status and can revoke or reissue it. Every issue, redeem, revoke and unlink is audited.

## Non-goals

- Card search by door number or voter ID, and any card that shows voter ID, phone or address to a non-admin.
- Logging in by voter ID or mobile number. Phone numbers are contact data only, never a credential.
- SMS, OTP, WhatsApp API sending. The admin sends the link by hand, as Reminders already work.
- Bulk issue to all 562 houses in one click (can come later; one at a time is enough to start).
- Changing the typed voter-ID link path or the fallback request path (except that approval becomes admin-only,
  see the write policy).
- Any resident write other than redeeming their own invite.

## Anti-goals (a failure even if it works)

- A forwarded or leaked link lets a stranger become someone else, silently.
- A redeemed or expired link still works.
- The invite preview leaks more than first name, surname initial and door number, or leaks anything for an
  invalid token.
- A "just this phone" session gets any access beyond the linked person's own household.
- The anonymous sign-in endpoint becomes a free way to create unlimited junk accounts.
- A resident is locked out with no recovery. Recovery is always: admin unlinks and issues a new invite.

## Constraints

- Free tiers only. Supabase free, Cloudflare Pages. Cloudflare Turnstile is free and is used as the captcha.
- CLAUDE.md rules: every new table gets RLS, an explicit `grant ... to authenticated`, a line in
  `supabase/tests/rls-smoke.sql`, never a table grant to `anon`. Anything callable without sign-in is a
  `SECURITY DEFINER` function, `revoke execute ... from public, anon, authenticated`, then an explicit grant to
  `anon` on that one function, with a test proving it returns nothing beyond its contract.
- Voter IDs stay admin-only and are never shown on any invite screen.
- Migrations are applied in filename order and named with the version Supabase records.

## Approaches considered

What the redeemed link gives the resident:

1. **Google only.** Reuses `people.user_id`. Rejected as sole option: residents without a Google account are stuck,
   which is the reason for this work.
2. **"Just this phone" only (anonymous session).** No account needed. Weakness: clearing browser data, a new phone
   or a reinstall means a new invite; a second device needs its own invite.
3. **Both on one page (chosen by the maintainer).** `redeem_invite` only binds `auth.uid()` to the person, so it is
   identical for Google and anonymous sessions. The extra cost over option 2 is one button and an "add Google
   later" action using Supabase manual identity linking.

Granularity: **per person**, not per house (chosen by the maintainer), so an owner and tenant sharing a door number
do not share one link.

## The design

### Data

New table `person_invites`:

| column | notes |
|---|---|
| `id` | uuid primary key |
| `person_id` | references `people`, on delete cascade |
| `token_hash` | sha256 hex of the token, unique. The token itself is never stored |
| `channel` | `link` or `qr` |
| `role` | `household_role`, used only if the person has no household membership yet (see Redeem) |
| `expires_at` | link: 7 days after issue. QR: 15 minutes after issue |
| `issued_by`, `issued_at` | admin user id and time |
| `redeemed_at`, `redeemed_by` | set once; `redeemed_by` is the `auth.uid()` that linked |
| `revoked_at`, `revoked_by` | set when an admin revokes or reissues |

At most one live (not redeemed, not revoked, not expired) invite per person; issuing a new one revokes the old.
RLS: admins can read all rows; nobody else reads or writes the table. Writes are only through the functions below.
The token is 128 random bits (`gen_random_bytes(16)`, base64url). The admin client receives the raw token exactly
once, in the return value of `issue_invite`, and builds `https://nb14-rwa.pages.dev/join#<token>` from it. The
token is in the URL fragment, not the query string, so it is not sent to the server, logged or put in a Referer.

### Functions

- `issue_invite(p_person_id uuid, p_channel text, p_role household_role default null) returns text` (token).
  Admin only. Refuses if the person already has `user_id`. Revokes any live invite for the person, inserts the new
  one with the expiry for the channel, writes `audit_log`. Needs `p_role` only when the person has no current
  household membership.
- `invite_preview(p_token text)` returns one row: `first_name`, `surname_initial`, `house_no`. **Callable
  by `anon`.** For an unknown, expired, redeemed or revoked token it returns no row (same response for all four,
  so nothing is learned). It never returns voter ID, phone, age, gender, relatives or full surname.
- `redeem_invite(p_token text) returns boolean` (true = linked; false = invalid for any reason, so the failure can be
  audited without the exception rolling the audit row back). `authenticated` only (an anonymous session is `authenticated`). In one
  transaction, with `for update` on the invite row: refuses if invalid; refuses if `auth.uid()` is already linked
  to a person; refuses if the person is already linked; sets `people.user_id = auth.uid()` and `confirmed = true`;
  creates a verified `household_memberships` row if none exists (role from the invite, not the head flag); sets
  `redeemed_at/by`; writes `audit_log`. **It never sets `is_primary_contact`.** Failed attempts are logged.
- `revoke_invite(p_invite_id uuid)`. Admin only, audited.
- `unlink_person(p_person_id uuid)`. Admin only, audited. Sets `people.user_id` to null and leaves the household
  membership in place. **This function does not exist today** (an earlier draft of this spec said it did); it is
  added here because recovery depends on it.
- `list_person_invites(p_house_no text default null)`. Admin only. Returns status per person (none, sent, redeemed,
  expired, revoked) for the Admin screen.

### Screens

- **Admin → a person:** "Invite" button. Choose "WhatsApp link" or "Show QR". Link: shows a drafted message and a
  copy button (matching how reminders already work). QR: shows the code full-screen with a countdown. After a redeem,
  the row shows "Linked on <date>". Revoke and reissue are on the same row.
- **Sign-in screen (added at approval):** only the logo, the app name and two large buttons: "Sign in with Google"
  and "Need an invite? Contact support" (a WhatsApp link to the committee's support number, set in
  `VITE_SUPPORT_WHATSAPP`, hidden if unset). All explanatory text is removed. The Privacy link stays in the page
  footer.
- **`/join` (public route):** reads the token from the fragment, calls `invite_preview`. Valid: shows "Hi
  Anil K., house 91A. Is this you?" with two buttons, "Continue with Google" and "Just this phone". Google runs the
  normal Google sign-in then `redeem_invite`. "Just this phone" runs Turnstile, `signInAnonymously`, then
  `redeem_invite`. Invalid: one generic message ("This link is no longer valid. Ask the committee for a new
  one."), the same for every cause.
- **Settings (signed-in "just this phone" user):** "Add Google to this account" calls `linkIdentity`, keeping the
  same user id so nothing is lost. Also a note that clearing browser data on this phone needs a new invite.

### Supabase auth changes (done once, in the dashboard)

Enable anonymous sign-ins, enable manual identity linking, turn on Turnstile captcha protection for sign-ups
(Supabase supports it natively and applies it to anonymous sign-ins). An anonymous user is the `authenticated`
role. Before enabling, every RLS policy and function that grants to `authenticated` must be checked to confirm it
depends on `my_house_nos()`, `is_admin()` or a similar linked-person test and does not use `using (true)`. Anything
that does is fixed in the same migration. An unlinked anonymous user must see nothing but the public pages.

### Edge cases

- Redeeming when the phone's session is already linked to another person: refused with a clear message.
- Two people open the same forwarded link: the first `redeem_invite` wins under the row lock; the second is told
  the link is no longer valid. The admin sees who redeemed (as an account, not a name) and can unlink and reissue.
- A stranger redeems a link meant for someone else: the preview step shows the intended person's first name and
  door, so a wrong recipient normally stops. If they continue, the real resident asks the admin to unlink and
  reissue. The 15-minute QR window and 7-day link window bound the exposure. This is the accepted residual risk
  of a bearer link, which is why the preview shows the name.
- Lost phone, cleared data or new device with "just this phone": admin issues a new invite for the person after
  unlinking. `unlink_person` is admin-only.
- A person with no household membership and no role chosen at issue: `issue_invite` fails and asks for a role.

### Tests

- `supabase/tests/rls-smoke.sql`: a line for `person_invites`; `invite_preview` returns nothing for bad, expired,
  redeemed and revoked tokens and only the four contract fields for a good one; `anon` has no table grant;
  `redeem_invite` is not executable by `anon`.
- `rls-admin.sql`: the grant check passes for the new table; non-admins cannot call `issue_invite`,
  `revoke_invite` or `list_person_invites`.
- Function tests (scratch Postgres via `scripts/db-test.sh`): single-use under a double redeem, expiry per channel,
  reissue revokes the old, redeem never sets `is_primary_contact`, redeem refused for an already-linked person or
  account, audit rows written.
- Web (`node:test` on `web/src/lib`): fragment token parsing, and the message-draft text.

### Write policy: admins only (added at approval)

Decision: only admins write to the database. No resident, linked or not, writes to any table, directly or through
a function. Residents read; the committee edits on a resident's behalf (as CLAUDE.md already says).

**The one exception is `redeem_invite`.** It writes (`people.user_id`, a household membership, the invite row, an
audit row) on behalf of a non-admin, but the authorisation is the admin-issued single-use token, not the caller's
role. It touches only the person the admin chose and nothing else. No other resident-initiated write exists.

To make the rule true, the same migration must remove what exists today:

- Drop policy `people_update_self` and revoke the column-level `update` grant on `people` from `authenticated`
  (it covers name, age, gender, relatives, phone, `show_phone`, `hidden_from_directory`). Admin edits go through
  `people_admin` as now.
- Revoke `execute` on `claim_house` from `authenticated` (the old invite-code claim; the UI no longer uses it).
  `house_claims` then has no resident writers.
- Change `approve_claim` and `reject_claim` to `is_admin()` only. Today a house's primary contact can approve
  tenant and family claims, which is a non-admin write.
- `committee_propose` and `admin_capabilities_propose` already require `is_admin()`. They stay.
- Audit every other `grant insert/update/delete` and every `security definer` function callable by `authenticated`
  and list each as admin-only or the `redeem_invite` exception. `log_action` stays server-side only (revoke
  execute from `authenticated` if it is currently granted).

Tests: a new section in `supabase/tests/rls-smoke.sql` signs in as a linked non-admin resident and as an
unlinked anonymous user, and proves every table `insert`, `update` and `delete` fails and every state-changing
function is refused, except `redeem_invite` for a valid token.

**Consequences for earlier plans.** The resident self-edit rights in `2026-12-10-people-data-and-linking-design.md`
(editing own record, adding family members, managing own phone numbers, the "newly added members" queue) are
dropped, and the plan for them is cancelled. Residents ask the committee, which edits for them. The directory
phone opt-in and the public-lookup opt-out are likewise changed by an admin on request; the privacy page must say
so. This raises the committee's workload and is a known cost.

## Left to the builder

- Exact wording of the WhatsApp draft and error messages, and the QR rendering library (a small client-side one,
  no network call, since the token must not leave the browser).
- Whether `list_person_invites` is paged. 688 people means it probably isn't.
- Layout of the Admin invite controls within the existing glass UI.
