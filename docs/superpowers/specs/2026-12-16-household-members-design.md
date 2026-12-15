# Add, edit and remove household members: design

Status: proposed, awaiting approval (2026-12-16).

## Why
The Family tab on a door is read-only. Nobody can add a person to a door, correct a name, age or relationship, or take
someone off it. Every correction so far (people added for doors 24 and 89, eight people removed from door 259) was done
with hand-written SQL. The 2026-12-10 people spec already allows residents to edit their roll-imported details, marked
as edited and audited; that was never built. The only button on a family card, "Add as new member", is an admin fee
action (it raises RWA membership charges), and is being renamed "Register as RWA member" so it stops reading like
"add a family member".

## Goals
- A household can keep its own member list correct: add a member, edit details, remove a member.
- Admins can do the same for any door, so no more SQL for routine corrections.
- Every change leaves an audit row, and nothing is ever hard-deleted from the app.

## Non-goals
- No change to RWA membership or fees (that stays with the admin "Register as RWA member" action).
- No voter-ID verification of new members, no photo upload.
- Changing who the head of family is stays an admin action for now.
- No bulk import UI.

## Anti-goals
- A resident removing someone who has fee records, an RWA membership or a login, which would orphan payment history.
- A resident reaching another household's members.
- A resident blanking the household so nobody is left to manage it.

## Rules (my calls, change any of them)
1. **Who manages:** any verified resident linked to the door (not only the head). Households are small and the head is
   often not the person using the app. Admins can manage every door.
2. **Add:** name (required), age, gender, relationship (father, husband, mother, other, with the relative's name), phone
   (optional, hidden until the person opts in). The new person is `source = self`, `confirmed = false`, shown with the
   existing "not confirmed yet" tag until an admin confirms.
3. **Edit:** name, age, gender, relationship, phone for anyone on the door. A person who has signed in edits their own
   phone-sharing choice themselves; the household cannot change their sign-in link.
4. **Remove:** "detach from door" (`people.house_no` set to null), nothing deleted. A resident may remove only a person
   who has no login, no RWA membership and no fee records, and who is not the head. Otherwise the button is replaced by
   "Ask the committee". Admins may detach anyone except the last member of a door.
5. **Audit:** each add, edit and removal writes an `audit_log` row with who did it and the before and after values.
6. **Visibility** is unchanged: age, gender and relatives stay visible only to the person, their household and admins.

## Approaches considered
- **A. Narrow SECURITY DEFINER functions** (`add_household_member`, `edit_household_member`, `remove_household_member`),
  each checking the caller's door and the rules above. Matches how `save_listing` works and keeps direct table writes
  admin-only. Recommended.
- **B. Widen RLS on `people`** so residents update rows directly. Less code, but RLS cannot express "no fee records" or
  field-level limits cleanly, and it would let a resident change `user_id` or `confirmed`.
- **C. Request queue:** residents ask, an admin approves. Safest, but it puts every spelling fix on the committee, which
  is the load this feature is meant to remove.

## Build outline (after approval)
- Migration: the three functions, each `SECURITY DEFINER`, `revoke ... from public, anon`, `grant ... to authenticated`;
  tests in `rls-admin.sql` for each rule (other household denied, fee-bearing person kept, last member kept, audit written).
- Web: add and edit form on the Family tab, a remove action with confirmation, resident and admin views.
- CLAUDE.md: record the narrow exception to "admin-only writes", next to the listings exception.

## Open for you
- Rule 1: any linked resident, or head of family only?
- Rule 4: may a resident remove a member, or only ask the committee?
