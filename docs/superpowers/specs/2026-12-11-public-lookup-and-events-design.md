# Public pages: door-number lookup and events

Status: decided by the maintainer on 2026-12-11, not yet planned. Amends the people-data design
(`2026-12-10-people-data-and-linking-design.md`) where noted. Events were a non-goal there; this spec brings the
public view of them forward, the full events feature is still its own spec.

## Intent and why

Residents will not make the effort to sign up. So the app has a public face that needs no login, like a
neighbourhood notice board, and login is only needed to change data. Editing stays behind a linked Google
account, or the committee edits on a resident's behalf.

## Decided by the maintainer

- Events and notices are visible to anyone, no login.
- A visitor can type a door number and see who the head of that family is, no login. The maintainer accepted that
  a determined person can scrape every door; this is a convenience feature, not a protected one.
- Limits on that lookup: one name for one door number, no search by name, no listing, and the name is shown as
  first name plus surname initial only.
- Editing needs a login (Google, linked as in the people-data design) or a request to a committee member.
- The full directory (several members, opted-in phones) stays behind sign-in as before.

## What the public can and cannot see

| Public, no login | Never public |
| --- | --- |
| Published events and notices | Phone numbers, voter IDs, age, gender, relatives |
| Committee names and roles | Fee status, other household members |
| Head of family for one typed door number (first name + surname initial) | Whether a house is vacant, roads, a list of doors or names |

## Lookup design

- One function, `public_house_head(p_door text)`, `SECURITY DEFINER`, `search_path` pinned empty. It returns at most
  one row: `listed` (boolean) and `label` (text).
- Input is trimmed and compared case-insensitively against the house key as printed in the roll (`91/1`,
  `13/1A`). A merged site returns its household's head, so 233 and 234 give the same answer.
- `label` is the first word of the head's name plus the initial of the last word (`Ramesh K.`). Indian names
  with leading initials (`K Ramesh`) come out poorly, so `people.public_label` (nullable) lets the committee
  override the derived value.
- `listed = false` and no label for every other case: no such door, vacant, no confirmed head, or the head has
  opted out. These must be indistinguishable to the caller, including response time as far as is reasonable.
- No autocomplete, no prefix match, no wildcard characters (`%`, `_`) passed through to a pattern match.
- Grants: this project grants `anon` nothing by default. The rule "never grant table privileges to `anon`" stays.
  Public pages are served only by `SECURITY DEFINER` functions: `revoke execute ... from public, anon,
  authenticated`, then `grant execute ... to anon, authenticated` on that one function. `anon` has no table
  access, so a mistake in a policy cannot expose a table.
- Opt-out: `people.hide_from_public` (boolean, default false). The linked person can set it for themselves; the
  committee can set it for anyone on request. Default is shown, so the opt-out must be announced (below).
- Scrape signal, not a lock: the function is volatile and counts lookups per hour per door in
  `public_lookup_counts` (hour, door, n; rows older than 30 days pruned). The Admin screen shows a banner when
  one hour has lookups for more than 150 distinct doors. There is no global ceiling that blocks the lookup,
  because that would let anyone switch it off for everyone (same reasoning as the linking design).
- `public_lookup_counts` is admin-read only: RLS, a policy for admins, `grant select to authenticated`, and a
  line in `supabase/tests/rls-smoke.sql`.

## Events (public view only; the feature is a later spec)

- `events` table with a `published` flag. Anonymous users read it only through `public_events()`, a
  `SECURITY DEFINER` function with the same grant pattern as above. Signed-in users and admins use normal
  RLS.
- Only the committee posts. No public comments, uploads or reactions; the maintainer alone cannot moderate them.
- Images: resize in the browser to about 200 KB before upload, to stay inside the free storage quota.

## Before launch

- Announce in the WhatsApp group that names appear by door number, with first name and initial only, and how to
  opt out. Update the privacy page to match.
- Do not seed or launch the lookup until the head of family is set for the houses it will answer for, otherwise
  most doors return `listed = false` and the feature looks broken.

## Tests (added to `rls-smoke.sql` and `rls-admin.sql`)

- `anon` has no select on any public table, and no execute on any function except the public ones listed here.
- `public_house_head`: a confirmed head returns the label; a vacant door, a nonexistent door, an unconfirmed
  head and an opted-out head all return the identical `listed = false`; `%`, `_`, empty and very long input
  return `listed = false`; a merged site returns the household head; the result never contains a phone, voter
  ID, or any second person.
- Counting: a lookup increments the hour's count; more than 150 distinct doors in an hour raises the banner;
  a non-admin cannot read `public_lookup_counts`.
- `public_events()` returns published events only and nothing from other tables.

## Left open

- Whether to add Cloudflare Turnstile in front of the lookup. It only works if `anon` has no execute on the
  function and a Pages Function calls it with a server-side key, which puts the service_role key (or a narrower
  role) in Cloudflare. Skip for now; revisit if the scrape banner ever fires.
- Exact label rule for names that don't fit "first word + last initial".
- Whether committee names and roles on the public page need each member's consent.
