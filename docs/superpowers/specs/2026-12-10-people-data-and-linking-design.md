# People data and account linking: design

Status: revised 2026-12-10 after review (four fixes and a three-part split accepted by the maintainer); awaiting
final approval. Date: 2026-12-10.

## Intent and why

The app is the RWA committee's working tool first, and a self-service view for residents second. Not every
resident will sign up, so the app must be useful to the committee even if only a minority ever sign in. A
resident who does sign in should reach their family's record with almost no effort: residents "won't take this
much effort".

Today the live database is empty. The imported roll (562 houses, 688 people) exists as a tested seed but has not
been loaded. Phone numbers are not recorded anywhere. The only way for a resident to attach to a household is an
invite-code claim that needs per-house codes sent privately and an approval, which the maintainer has decided is
too heavy and no longer required.

This design covers the people data (household, members, phones, voter ID), how a Google account becomes linked
to a person, and who may edit what. It is the first of several pieces. Events and activities, fee amounts, and the
committee's payment, notice and role screens are separate specs.

## Delivery split

This design is built as three separate plans, in this order. Each ships and is tested on its own, and each gets its
own `superpowers:writing-plans` pass.

1. **Foundation and seed.** Schema for `houses.household_no`, `main_road`, `cross_road`, `person_identifiers`,
   `person_phones` (empty), the regenerated seed, and loading it. The DB stops being empty. The voter-ID import
   happens here, with the capability rule below.
2. **Linking.** The link screen, `link_by_voter_id`, the fallback request and approval, unlink, audit rows,
   rate limits.
3. **Phones and editing.** Phone numbers and their rules, resident edits, the "newly added members" list, the
   privacy page update.

The sections below describe the whole design. Each is tagged by the plan that builds it only where that is not
obvious from the order above.

## Goals

- All imported data is on board, not only the columns the first seed kept.
- A household is a house number, or several house numbers the committee has merged (two or more sites owned
  together, such as 233 and 234). People are grouped by household everywhere.
- Each person can have several phone numbers.
- Voter ID is stored per person, optional, and unique when present.
- A resident who is on the roll links their Google account by typing their voter ID: one field, no approval.
- Everyone else (tenants, non-voters, anyone not matched) can link by house number and name, with approval.
- Committee and residents can both edit household data. Every change is recorded.
- A resident sees their family's details and their house's paid/unpaid fee status.

## Non-goals

- Events and activities (later spec).
- Fee amounts. Residents see paid or unpaid only (next version adds amounts).
- Committee screens for payments, notices and roles (later specs).
- Phone OTP, SMS, any paid service. Zero budget stays.
- Deleting the invite-code claim code. It stays in the database, unused by the UI.
- Visual redesign. The existing styling stays until a later spec.

## Anti-goals (a failure even if it works)

- A casual stranger with a Google account sees a family's phone numbers or fee status. (A determined person who
  looks up someone's voter ID on the ECI site can still link as that person. The maintainer has accepted this:
  the voter-ID path is friction, not a lock. See Approaches.)
- A voter ID leaks to residents, to the directory, or to an API caller who is not an admin.
- A resident is locked out because their record can't be matched, with no way to ask the committee.
- A resident edits another household's data.
- A stranger who links first as someone else, locks that person out, or becomes the approver for their house.
- Anyone, by failing guesses, switching off linking for everyone else.

## Constraints

- Free tiers only. Supabase free, Cloudflare Pages. No new paid dependency.
- Project rules (CLAUDE.md): every new table gets RLS in its migration, an explicit `grant ... to authenticated`
  (this project grants nothing by default), never a grant to `anon`, and checks added to `supabase/tests/`.
  `rls-admin.sql` fails if a public table has no grant.
- Table writes by residents go through `SECURITY DEFINER` functions. The `people` table is column-restricted for
  `authenticated`, so inserts and edits of core fields cannot go through the table directly.
- Residents see paid/unpaid only, never amounts. The directory shows name and house number, plus a phone only if
  that number is opted in. Age, gender and relatives are visible to the person, their household and admins.
- The roll is not complete: registered adults only, 538 voters across 196 of 562 houses. Children, non-voters and
  newcomers are missing and must be addable.
- Voter IDs now exist for all 539 voters in the roll workbook: 535 from the roll PDF (OCR, each checked against the
  workbook, and all disputed or unclear cards checked by eye against the PDF) and 4 typed in by the maintainer
  because their cards were not found in the PDF. They live only in a local, gitignored file and are never committed
  or pasted into chat. The 4 typed-in IDs are not checked against the roll and are flagged as such on import.

## Approaches considered

How a signed-in Google account becomes a person:

1. **Request and approve (house number + name, committee approves).** Reuses existing claim code with the invite
   code removed. Rejected as the main path: residents must wait and the committee gets a queue for every
   household.
2. **House number plus a tap on your own name, instant.** Least effort, but nothing stops a stranger. Phones and
   fee status would be open to anyone who types a house number. Rejected.
3. **Pre-register emails.** The committee collects Google emails first. Rejected: no emails exist, and
   residents could not start on their own.
4. **Voter ID, auto-matched, with request-and-approve as fallback.** Chosen by the maintainer. One field for
   people on the roll, approval only for the exceptions. Weakness: EPIC numbers are not secret (the ECI site
   looks them up by name), so this is friction, not a lock; and tenants and non-voters have no ID on the roll.
   Mitigated by a per-account rate limit, a full audit trail, the fallback path, a committee alert on unusual
   failure volume, and the rule that a voter-ID link never makes someone the approver for their house (see Linking).

## The design

### Data

- `people`: unchanged shape. One row per person; `house_no` is the site the person is on. `user_id` (unique)
  links one Google account to one person.
- `houses.household_no`: the house number whose household this site belongs to. It defaults to the site's own
  number. Merged sites share one value, so 233 and 234 can both point at 233. A household is every site with the
  same `household_no`. `my_house_nos()` and every household-scoped rule below expand to all sites in the
  household, so one person on 233 sees and edits the people recorded on 234 as well. The committee sets and
  clears merges from the Admin screen, each logged. Fees are per person, not per site, so a merge never doubles
  a charge.
- `houses.main_road`, `houses.cross_road`: nullable text, as recorded in the RWA site list ("8th main",
  "2nd A cross"). A door belongs to a site by `plot_no` (already present: 522 plots across 562 door numbers), so
  flats such as 49A and 49/1 share their site's roads. Coverage is partial (see Sources).
- Family head: the person flagged `is_primary_contact` on the household membership. For a house the roll already
  matches to its registered life member, that member is the proposed head, set at seed time. Where there is no
  match the head is set by the committee, or by the first verified member as today. A head's voter-ID link also
  makes them the contact who approves tenant and family-member requests.
- `person_phones`: `id`, `person_id`, `number`, `label` (mobile, home, work, other), `show_in_directory`
  (default false), `share_with_household` (default false), timestamps. Many per person. See the phone rules
  below. The old single `people.phone` is migrated into this table and then no longer written.
- `person_identifiers`: `person_id` (primary key), `voter_id` (unique, normalised to upper case without spaces).
  Admin-only. Residents and the directory never read it. Blank for people without an ID.
- Seed: regenerate to include the columns the first seed dropped: last dues year, address as printed, flags, and
  the "likely family of RWA member X" hint. Where a column has no home in the schema it goes into a notes field,
  not lost. The invite-code generation can stop.

### Linking

1. First sign-in shows a single screen: "Enter your voter ID number" with a second option, "I don't have one /
   I'm not on the roll".
2. **Voter-ID path:** `link_by_voter_id(voter_id)` normalises the value, matches `person_identifiers`, and if the
   person has no account yet, sets `people.user_id`, creates the verified household membership, and writes an
   audit row. No approval. Failed attempts are logged. After 5 in an hour from one account, that account is
   refused until an admin resets it. There is no global ceiling that pauses the path, because anyone could trip it
   on purpose and push every resident into the manual queue. Instead, 100 failures in an hour across all accounts
   raises an alert on the Admin screen (no automated action), so someone using many Google accounts is noticed
   and handled by hand. A person who already has an account cannot be linked a second time.
   **A voter-ID link never sets `is_primary_contact`.** A house gets a primary contact only when the committee sets
   one or approves a fallback request. This stops a stranger who links first from also approving everyone else's
   requests.
   **Squatter recovery:** if a real resident finds their record already linked to another account, the link screen
   offers "This is me, but it's linked to someone else". It creates a request for the committee, which can unlink
   the other account and relink. Every link and unlink is audited.
3. **Fallback path:** the resident gives house number, name and role (owner, tenant, family member). This creates
   a pending request using the existing claim table and approval function.
   - Owner claims need an admin.
   - Tenant and family-member claims can be approved by the house's primary contact or by an admin. The primary
     contact already exists in the data model: `household_memberships.is_primary_contact`, set on the first
     verified member of a house who is approved through the fallback path or set by the committee. A voter-ID link
     does not set it. A house with no primary contact has its requests approved by the committee. Most houses
     start this way.
   - The approver attaches the request either to an existing unlinked person at that house (picked from a list)
     or creates a new person. There is no automatic name matching. Duplicates are merged by the committee.
4. Committee can unlink any account. Every link and unlink is in `audit_log`.
5. Someone signed in without a committee role and without a link sees the link screen. A user with neither role
   nor link and a pending request sees its status.

### Who can edit what

- **A linked resident** can add a family member to their household and edit their own record. They can also edit
  the name, age, gender and relation of people in the household who have no account of their own (children,
  elderly parents, anyone not linked). They cannot edit another linked person's record. This is the same rule as
  for phone numbers, so an owner and a tenant who share one house number cannot rewrite each other. Reading is
  unchanged: the person, their household and admins see age, gender and relatives. Phone numbers follow the rules
  below.
- **Phone numbers belong to the person.**
  - A linked person's numbers are visible to that person and to admins only, unless they switch on
    `share_with_household` for a number. The directory shows a number only if `show_in_directory` is on.
  - People who have no account of their own yet (children, elderly parents, anyone not linked) have their numbers
    managed by any linked member of the household. Those numbers are visible to the household.
  - A resident can edit their own numbers and those of people with no account. They cannot edit another linked
    person's. This matters where an owner and a tenant share one house number: neither can read, nor rewrite, the
    other's numbers unless it is shared.
- **A member added by a resident** starts unconfirmed. The household sees them straight away. They stay out of the
  directory until the committee confirms them, from a "newly added members" list on the Admin screen. This limits
  what a wrong or malicious account can publish.
- **Voter IDs** are read, entered and corrected only by admins who hold the `can_manage_voter_ids` capability: a
  per-person field on the Admin screen, plus a one-off bulk import (SQL generated locally from
  `seed-data/ocr/voter_id_final.csv`, never committed). The capability is held by named admins, initially the two
  current admins (the joint treasurer and the committee-member account), granted and revoked through the same
  second-admin-approval route as roles. Other admins and the auditor cannot read or write voter IDs, and the
  grant, the RLS policy and the functions all check the capability, not just `is_admin()`. The voter-ID link path
  itself does not need the capability: it compares inside a security-definer function and never returns an ID.
- **"Admin" means any approved, in-term committee role except auditor**, the treasurer and joint treasurer
  included, as `is_admin()` already works. Admins unlink accounts, confirm added members and edit other
  households. An auditor cannot read `people`, phones or voter IDs.
- **Committee** can edit any household and can correct a person's house, merge duplicates, and clear links.
- All edits go through `SECURITY DEFINER` functions that check the caller's household or admin role, and write the
  old and new values to `audit_log`. A resident cannot change `house_no`, `confirmed`, `source`, `user_id`, or a
  voter ID.
- Resident edits to roll-imported fields (name, age, gender, relative) are allowed but marked as edited, so the
  committee can tell original roll data from later changes. This is a design call, flagged for review.

### Screens

- Link screen (above).
- Home: the household grouped as a family with each member's phone numbers, add/edit controls, fee status, and
  committee posts (notices as they exist today). Fee status is per person, per fee type, per year, as
  `my_fee_status()` already returns it: paid or unpaid, no amounts. Owner and tenant each have their own rows.
- Directory: unchanged rule (confirmed people; name, house, opted-in phone). Admins see the whole roll with
  unclaimed people tagged.
- Admin: pending link requests, plus a list of linked accounts with unlink.
- Privacy page: updated to say voter IDs and phone numbers are stored, who can see them, and that voter IDs are
  admin-only.

### Testing

Extend `rls-admin.sql` and `rls-smoke.sql`: voter-ID link succeeds once and only for an unlinked person; a wrong
ID is rejected and logged; the sixth failed attempt in an hour from one account is refused; 100 failures in an hour across accounts raises a
committee alert and does NOT block a valid voter-ID link by a different account; a voter-ID link does not set
`is_primary_contact`, so the linked person cannot approve a tenant request; a resident can raise a "linked to
someone else" request and an admin can unlink and relink; a non-capability admin cannot read `person_identifiers`
or run the voter-ID import functions; a resident cannot edit another linked person's name, age, gender or relation
but can edit those of an unlinked housemate; an added member is hidden from the directory until confirmed; a resident cannot read
`person_identifiers`, another household's phones, or write outside their household; an admin can; and the grant
guard covers the new tables. Resident edits produce audit rows. Phone rules: a linked person's number is hidden from housemates until shared,
and from a different household entirely; an unlinked person's number is visible to the household and editable by
any linked member; a resident cannot edit another linked person's number. Merged sites: a resident on 233 sees and
edits people recorded on 234 once the two share a `household_no`, and nobody outside that household can; undoing
the merge restores the separation; a merge does not create a second fee charge.

## Decided by the maintainer

- Committee and residents can both edit their data.
- Phone numbers: many per person, not recorded today.
- Voter ID: optional, unique when present.
- Link by voter ID for those on the roll, fallback to house number + name with approval for everyone else.
- Claim by invite code is not required.
- Paid/unpaid only for now.
- Events and activities are deferred.

## My calls (please check)

- `person_identifiers` as a separate admin-only table, not a column on `people`.
- Per-number directory opt-in on `person_phones`, not a per-person flag.
- 5 failed attempts per hour limit per account. No global pause; an alert at 100 an hour instead.
- Residents may edit roll-imported fields, marked as edited, for their own record and for unlinked housemates only.
- Voter ID stored in plain text in an admin-only table, not hashed. Hashing is optional hardening.
- A `can_manage_voter_ids` capability, held initially by the two current admins, gates reading and writing voter IDs.
- Houses with no primary contact (most of them at the start) have their requests approved by the committee. A
  voter-ID link never makes someone the primary contact.
- A "linked to someone else" request is the recovery path from squatting.
- Approvers attach a request to a listed existing person or create a new one; no automatic name matching.
- Resident-added members stay out of the directory until the committee confirms them.
- Admin-entered voter IDs: a per-person field plus a one-off bulk import.
- Fee status shown per person per fee type per year, as it is today.
- Merged sites modelled as `houses.household_no`, not a separate groups table.
- Candidate merges come from the workbook's "Merged cells" issues (the Read-me names several, including 233-234);
  they are proposed to the committee, not applied automatically.
- `share_with_household` default off, as one flag per phone number.

## Household scope (settled)

A household is a house number, or several merged sites. Where a building is split into units, each unit already
has its own number (the roll has about 38 suffixed numbers across 8 base numbers, such as 49A and 49B), so
grouping by number is right there. Where an owner and a tenant share one plain number, they are one household for
the roll and for fee rows, but phone numbers stay private to their owner (see Who can edit what). The roll does
not mark tenants, so how many rentals share a number is not known. No separate owner/tenant household is built.

## Sources of data (as found, 2026-12-10)

- **Voter roll workbook** (`Residents_by_House_clean.xlsx`): 562 door numbers, 688 people after dropping one
  duplicate, member types, flags, 79 logged issues. No roads, no voter IDs. 539 of the people have a roll serial
  (the earlier "538 voters" figure was off by one); the other 149 are non-voters or additions.
  **House numbers are stored as printed in the roll** (for example `91/1`, `13/1A`, `227/228`), and the workbook's
  `House No` column is the site key. The roll often prints free text instead (`No 103 Inchara`, `Flat No-512`,
  `C/O ...`, or the number run into a floor or cross-road). The seed keeps the printed text in `address as
  printed` and keys on the workbook's `House No`. It never rewrites either.
- **RWA site list with address** (`site_wise_list_with_address_07112025.xlsx`): 515 house numbers (511 also in the
  roll workbook, 4 only here, 51 in the workbook only). The `Address` is three columns:
  - main road for 138 sites (for example "4th main"), cross road for 245 sites (for example "2nd A cross"), and
    a constant block/stage/city string. Only 6 sites have both a main and a cross, and 148 have neither, so the
    list records at most one road per site, not a full address.
  - the registered member's name and member type, and one dues cell per year from 2017-18 to 2026-27. A cell
    holds "Paid" or a receipt like `363/100223` (receipt number / date); 2025-26 has 12 entries and 2026-27 none.
  - A blank cell means "no record", not "unpaid": many sites are vacant or non-members. Unpaid must not be derived
    from blanks.
- **Voter IDs:** obtained by OCR of the image-only roll PDF, checked against the workbook, plus 4 typed in by the
  maintainer (see Constraints). A list of family heads' IDs is not in any file found, so family heads are still set
  as described under Data.
- **Not in any file:** phone numbers, and a second road for sites that only list one.

## Open and left to the builder

- Importing the site list: roads onto `houses`; the registered member to a roll person where the names match;
  historical "Paid" or receipt entries as paid subscription records against that member. The four house numbers
  that appear only in the site list, and the 51 that appear only in the roll workbook, need a decision before
  loading.

- Importing the voter IDs: the committee decides whether the 4 typed-in IDs go in as they are or after being
  checked against the roll.
- 76 people marked "Yes (member)" with no LM/AM type, and 5 ambiguous AM/LM memberships, need a human decision
  before fee charging.
- Exact table and function names, UI layout, rate-limit storage, reset mechanism for a locked account.
- Whether to build a bulk-approve screen for the fallback queue.
