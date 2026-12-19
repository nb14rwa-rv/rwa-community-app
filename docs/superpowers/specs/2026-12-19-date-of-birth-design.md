# Date of birth, age analytics and age-range filter (2026-12-19)

## Why
A typed age goes stale every year. A date of birth keeps age correct on its own and lets admins see the community's gender and age mix (Dashboard) and filter the Directory by age range and gender.

## Decision that changes
Supersedes the 2026-12-16 line "no other personal fields (no ... date of birth ...)". Date of birth is now stored. Visibility is unchanged from age: the person, their household and admins only. It never appears in the resident Directory or any public page.

## Goals
- `people.dob` (date) and `people.dob_estimated` (boolean). Age is always derived, never stored.
- Existing rows: `dob = 1 Jan of (REFERENCE_YEAR - age)`, `dob_estimated = true`, where `REFERENCE_YEAR = 2026` (a single constant at the top of the migration). Rows with no age stay null.
- Forms take a date of birth, with an "I only know the year" option that saves 1 Jan and sets `dob_estimated`. Estimated dates display as "about 1984".
- Admin Directory filter: min-max age range plus the existing bands and gender.
- Admin Dashboard card: gender counts, and age-band counts split by gender. Counts only, unknown shown as "unknown".

## Non-goals
Birthday reminders, showing DOB to neighbours, requiring DOB of anyone, a second conversion rule: the migration and the seed script (which writes an estimated DOB through `roll_age_to_dob`) share one function.

## Constraints
- `age` cannot be a generated column (needs `current_date`, not immutable), so use `person_age(dob, on)`, which uses today's date in `Asia/Kolkata` (Supabase runs in UTC) and takes an optional date so the 29 Feb rule is testable.
- The under-18 blood-donor rule and "unknown age counts as adult" stay exactly as they are, now fed by `person_age`.
- Any new function: no execute for anon; admin-only for the dashboard aggregate. Tests in `rls-smoke.sql` / `rls-admin.sql`.
- Migration file named with the version Supabase records. Not applied to the live project until Vinay has seen it.

## Approaches
1. **Derived `person_age(dob)`, drop `age`** (chosen): one source of truth; touches about eight functions.
2. Keep `age` and refresh it with a daily pg_cron job: smaller diff, but two fields can disagree and the job can silently fail.
3. Store DOB, leave `age` as a stale fallback: rejected, it recreates the problem.

## Parts
- Migration: add columns, backfill, `person_age()`, rewrite every function that read `age` or took `p_age` (`p_dob`, `p_dob_estimated`), including household change requests and their `age` column, then drop `people.age` and the column-level update grant on it (grant `dob, dob_estimated` instead).
- `admin_demographics()` (admin only): gender counts and band-by-gender counts.
- Web: `dob.ts` helpers (age from dob, estimated label, year-only to dob) with node tests; forms in `AddFamilyMember` and `MemberActions`; `HouseholdDetail`, `HouseholdRequestsSection`, `memberFormat`, `profileUtils`, `Directory`; `directoryFilter` age range; `FilterSheet`; Dashboard card.
- Docs: `Privacy.tsx` text, `CLAUDE.md` decision line.
