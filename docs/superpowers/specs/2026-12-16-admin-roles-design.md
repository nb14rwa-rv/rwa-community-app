# Admin roles: super admin and admin

Date: 2026-12-16. Status: approved by Vinay ("yes, go ahead"). Size: medium (migration, screen, tests).

## Intent
The association has no fixed term end, so term-bound committee designations do not fit. Two roles replace them:
**super admin** (the association's own account) and **admin**. Everyone else is a member, with no record.

## Decisions this changes
- CLAUDE.md said "Committee roles are term-bound, and a new admin needs a second admin's approval." Reversed: no term
  dates, no designations, no auditor role, and the super admin adds or ends admins alone.

## Rules
- Super admin: every admin power, plus adding and ending admins. Set by hand in SQL (never by the app, never in a
  committed file), so it can only change by a deliberate act of the maintainer.
- Admin: everything admins could do before, but cannot add or end admins.
- The super admin cannot be ended from the app. Ending takes effect at once and is audited.
- A person must have signed in once to be added: pick a signed-in resident, or enter the Google email of an account.

## Design
- Table `admin_grants(user_id pk, is_super, granted_by, granted_at, ended_at, ended_by)`, RLS read for admins, select
  grant only; all writes through `grant_admin(person, email)` and `end_admin(user)` (super admin only, audited as
  `admin_granted` / `admin_ended`).
- `is_admin()` and `is_super_admin()` read it. `is_auditor()` now returns false so existing policies stay valid.
- `admin_list()` (admins) and `signed_in_people()` (super admin) feed the Admin screen's "Admins" section.
- `committee_roles` stays read-only until a later cleanup; `approve_committee_role` and the propose policy are gone.
- Existing in-term admins were copied across by the migration.

## Risks accepted
- The super admin is a shared Google account: anyone with its password holds every admin right and audit rows name the
  account, not a person. If it is lost, admins can only be added by SQL.
- Admin access never lapses on its own; the Admins list is how a stale admin is spotted.
