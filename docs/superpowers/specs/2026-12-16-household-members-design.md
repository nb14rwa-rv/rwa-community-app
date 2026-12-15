# Add, edit and remove household members, and separate doors for tenants: design

Status: built and applied (2026-12-16). Supersedes the earlier "unit label" idea.

## Why
The Family tab was read-only and a tenant or flat had no place of its own. Corrections (people for doors 24 and 89,
eight people off door 259, a tenant on 256) were hand-written SQL. Fees are collected from owners and tenants, who are
different families, so each family needs its own door.

## Model
- A **door** is one family. A tenant, or a flat in an apartment, gets its own door beside the owner's (91A/1, 91A/A, 256/1):
  same plot and roads, its own household, tile, fees and badge. The owner's family cannot see or add to it.
- One person pays the RWA fees for a door; the rest of that family is covered. Owner pays membership + subscription,
  tenant pays subscription only.
- A new owner or a new house: an admin adds the door (if it is not in the list) and the person, and registers who pays.

## What each person can do
| | Resident of the door | Admin |
|---|---|---|
| Add a family member (name, age, gender, relationship, mobile) | yes | any door |
| Edit name, age, gender, relationship | yes, except a person who has signed in (they edit themselves) | anyone |
| Remove (detach from the door, nothing deleted) | only someone with no login, no RWA membership, no fee records, not the head; otherwise "ask the committee" | anyone without a login; an active membership is ended today, head record cleared |
| Create a door (`add_door`) | no | yes |
| Register who pays (owner or tenant) | no | yes, in the add form or on an existing person |

New people are `source = self`, `confirmed = false` (shown "not confirmed yet"). A mobile entered is shared with the
household only. Every add, edit, removal and door creation writes an `audit_log` row (edits keep before and after).

## Implementation
Migration `20261215095938_add_household_member.sql`: `add_door`, `add_household_member`, `edit_household_member`,
`remove_household_member`, all SECURITY DEFINER, `revoke ... from public, anon`, `grant ... to authenticated`. Direct
writes to `people` and `houses` stay admin-only (a narrow exception, like `save_listing`). Tests are in `rls-admin.sql`.
Web: `AddFamilyMember`, `MemberActions` (edit, remove), `RegisterPayer`, `AddDoor` on the Family tab.

## Known gaps
- Head of family: the first person an admin adds to an empty door becomes its confirmed head (migration
  `20261215100852_head_on_first_member.sql`). A resident's add never sets one, because a head's name is shown publicly.
  There is still no screen to change a head later.
- Moving an existing person to another door is a data fix (done by script for 256/1), not a screen.
- Phone numbers are added at creation only; there is no screen to change them.
