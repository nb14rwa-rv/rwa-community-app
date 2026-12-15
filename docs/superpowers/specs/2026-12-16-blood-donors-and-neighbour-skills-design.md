# Blood-donor list and neighbours' skills: design

Status: approved and built (2026-12-16). Occupation lives in the existing resident Directory, not a separate list.

## Why
The committee wants (1) an emergency blood-donor list residents can use, and (2) a directory of neighbours' professional
skills, shown with the Services directory so a resident can find a doctor, lawyer or electrician next door. Both start from
two optional facts about each family member: **occupation** and **blood group**.

## Goals
- Capture occupation and blood group for each family member, optionally, in the same add and edit forms.
- Let a person opt in to appear in the donor list, and separately in the neighbours' skills list.
- Show both lists to signed-in verified residents and admins only, never publicly.
- Nudge households to fill the details in, gently.

## Non-goals and anti-goals
- Not collected: emergency contact, date of birth, vehicle numbers, medical conditions (decided: too much information).
- Nothing is required. Occupation and blood group are never mandatory (as already decided for the services directory).
- Never public: no anonymous access, no listing in the public door lookup.
- A person must never appear in a list they did not opt in to. Blood group is never shown outside a list the person
  joined, except to their own household and admins.

## Rules (my calls, change any)
1. **Fields** on `people`: `occupation` (free text, up to 60 characters), `blood_group` (A+, A-, B+, B-, AB+, AB-, O+, O-,
   or empty), `share_occupation` (default false), `share_blood_donor` (default false).
2. **Visibility of the raw fields:** the person, their household and admins, the same as age and gender.
3. **Donor list** (shown in the resident Directory, not a separate list): people with `share_blood_donor` and a blood group.
   Shows name, door, blood group and a phone if one is on file. Changed after build: no age or phone is required to opt
   in, because many people have no age recorded. An unknown age counts as an adult; a person known to be under 18 cannot be
   listed. Filterable by group. Signed-in verified residents and admins only.
4. **Skills list** (`neighbour_skills`): people with `share_occupation` and an occupation. Shows name, door, occupation, and
   a phone only if that phone is already shared in the directory. Residents and admins only.
5. **Who opts in:** a person who has signed in opts in themselves. For a family member without a login, an adult in the
   household may record the choice on their behalf, with the consent wording shown; admins can too. A person with a login
   can undo it any time, and their choice overrides the household's.
6. **Withdrawal:** turning a switch off removes the person from the list at once. Removing a person from a door removes
   them from both lists (no door, no listing).
7. **Hidden from directory:** a person marked `hidden_from_directory` never appears in either list.
8. **Audit:** every change to these fields, and every opt-in or opt-out, writes an `audit_log` row.

## Screens
- Add and edit family member forms gain Occupation, Blood group, and the two opt-in switches (each with one line of
  plain-language wording; donor switch disabled with a reason for under-18s or when no phone is on file).
- **Services** page gets three views side by side: Businesses (today), **Neighbours** (skills), and **Blood donors** (group
  filter).
- **Complete your family's details** card on the Family tab, shown to household members while any adult has no
  occupation or blood group recorded; dismissible, not shown to admins on other households.

## Approaches
- **A. Columns on `people` plus narrow SECURITY DEFINER functions** (`set_member_profile`, `blood_donors`,
  `neighbour_skills`, and a household read of the two fields). Matches the existing pattern and keeps access in one
  place. Recommended.
- **B. A separate `person_profile` table.** Cleaner if more fields were coming, but there are two fields and "etc" was
  dropped, so it adds joins for no gain.
- **C. Reuse `business_listings` for skills** (one row per opted-in person). Puts skills in the existing directory at once
  but forces an address, approval and categories onto what is only a one-line occupation.

## Build outline (after approval)
Migration (columns with checks, four functions, grants, no table access for `anon`), tests in `rls-admin.sql` for every
rule above including under-18, no phone, hidden, no login, withdrawal and visibility, web forms and lists, the prompt
card, `CLAUDE.md` decision entry, and the privacy page text.

## Open for you
- Rule 5: may an adult record a donor opt-in for a family member who has no login, or must each person do it
  themselves? (Recommended: allow it, with consent wording, because most members have no login.)
- The age floor of 18 for donors, per the usual donation age. Is that right for the association?
