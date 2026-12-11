# Foundation and Seed Implementation Plan (plan 1 of 3)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the people-data schema (households, roads, voter IDs behind a capability, phones table, admin-only import info), regenerate the seed from the roll workbook and site list, and load it plus the voter IDs into the live Supabase project.

**Architecture:** Three SQL migrations, each with RLS, an explicit grant and tests in the same change. The seed builder reads CSVs exported from the two workbooks and writes gitignored SQL; fixtures for its tests are synthetic. Nothing resident-facing changes in the web app.

**Tech Stack:** Postgres 16 (Supabase), psql tests run in Docker, Node 20 (`node --test`), Python + openpyxl for workbook export.

**Spec:** `docs/superpowers/specs/2026-12-10-people-data-and-linking-design.md` (the Data, Sources and Delivery split sections). Plans 2 (linking) and 3 (phones and editing) follow and are out of scope here.

## Global Constraints

- Free tiers only; no new paid dependency.
- Every new table: RLS enabled and policies in the same migration, `grant select, insert, update, delete on <t> to authenticated` in the same migration, never a grant to `anon`, and a line in `supabase/tests/rls-smoke.sql`. `rls-admin.sql` section 0 fails if a public table lacks the grant.
- New SECURITY DEFINER functions: `revoke execute ... from public, anon` and `grant execute ... to authenticated` in the same migration (pattern in `20261210084137_lock_function_grants.sql`).
- Apply every migration in filename order; after applying to Supabase, name the file with the version Supabase records.
- Never commit resident data, CSV/XLSX, `seed-data/`, `.env*`, or the service_role key. Voter IDs never go in chat; only counts.
- Residents see paid/unpaid only; directory shows name and house number only. Nothing in this plan widens what a resident can read.
- House numbers are stored as printed in the roll or workbook; no rewriting (`91/1` stays `91/1`).
- Voter IDs are stored upper case without spaces, unique when present, readable and writable only by admins holding the `voter_ids` capability.
- Test fixtures committed to the repo are synthetic (invented names and IDs).
- Nothing in this plan sets `household_memberships.is_primary_contact`. The family head is display-only (`house_heads`, admin-only), and a proposed head is not shown anywhere until `confirmed` is true.

## Review Focus

- Voter-ID CSV rows with lower case, inner spaces or a duplicate ID: normalised on insert; a duplicate across two people is rejected, never overwritten.
- `household_no` pointing at a missing house, at itself via a chain (A to B to C) or at a house that is itself merged: rejected, so a household is always one level deep.
- A capability holder whose committee term has ended or who is an auditor: loses voter-ID access at once (capability alone is not enough).
- Seed values containing quotes or slashes (`5/1 Sri 'Nilaya'`, `O'Brien`): escaped correctly in generated SQL.
- Roll or workbook rows with a blank house number, an unknown house, or an ambiguous membership: reported, never crash and never silently dropped.
- Running `seed.sql` twice: the second run fails and loads nothing (single transaction).

---

### Task 1: Local DB test runner

**Files:**
- Create: `scripts/db-test.sh`
- Modify: `supabase/tests/README.md` (replace the manual loop with this command, keep the Docker note)

**Interfaces:**
- Produces: `bash scripts/db-test.sh` exits 0 only if `rls-smoke.sql` and `rls-admin.sql` both pass. Used by Tasks 2, 3, 4.

- [ ] **Step 1:** Write `scripts/db-test.sh`: start `postgres:16` container named `rwa-db-test` on a random free port, wait for readiness, then for each of two fresh databases (`rwa_test`, `rwa_admin_test`) apply `auth-stub.sql` and every migration in filename order with `ON_ERROR_STOP=1`, run the matching test file, remove the container on exit (trap). Print `DB TESTS PASSED` at the end.
- [ ] **Step 2:** Run `bash scripts/db-test.sh`. Expected: `DB TESTS PASSED` against the six existing migrations (this proves the runner before any change).
- [ ] **Step 3:** Commit `Add one-command local DB test runner`.

### Task 2: Migration A: households, roads, admin-only import info

**Files:**
- Create: `supabase/migrations/20261211000001_household_and_roads.sql`
- Modify: `supabase/tests/rls-smoke.sql`, `supabase/tests/rls-admin.sql` (new section 8)

**Interfaces:**
- Produces: `houses.household_no text not null references houses(house_no)` (defaults to own `house_no` via before-insert trigger), `houses.main_road text`, `houses.cross_road text`; `set_household_no(p_house_no text, p_household_no text) returns void` (admin only, null resets to own number, audited as `household_set`); `my_house_nos()` now returns every site sharing a `household_no` with the caller's verified sites; tables `house_import_info(house_no text primary key references houses on delete cascade, last_dues_year text, rwa_status text, rwa_members text, flags text)` and `person_import_info(person_id uuid primary key references people on delete cascade, address_as_printed text, flags text, hint text)`, both admin-only (`is_admin()` for all operations). Family head, display only, in its own admin-only table so residents cannot read unconfirmed proposals (`houses` is readable by every signed-in resident): `house_heads(house_no text primary key references houses on delete cascade, person_id uuid not null references people(id) on delete cascade, source text not null check (source in ('registered_member','roll_relations','sole_resident','committee')), confirmed boolean not null default false)` with RLS and `is_admin()` policies for all operations, a grant to `authenticated` only, and a line in `rls-smoke.sql`; `set_house_head(p_house_no text, p_person_id uuid) returns void` (admin only; the person must be on that house or on a house in its household; upserts the `house_heads` row with `source='committee'` and `confirmed=true`; a null person deletes the row; audited `head_set`); `confirm_proposed_heads(p_source text) returns int` (admin only; sets `confirmed=true` on every unconfirmed `house_heads` row with that source, returns the count, and raises on a source not in the check list; audited `heads_confirmed`). The head never touches `household_memberships.is_primary_contact` and lives outside `houses`: that flag lets its holder approve other people's requests, so a seed that set it would let anyone who types the head's (public) voter ID approve claims for the house.
- Consumes: `is_admin()`, `log_action()`, `my_house_nos()` from the initial schema.

- [ ] **Step 1: Write failing tests** in `rls-admin.sql` section 8 (set up its own houses, people and a verified membership by direct insert as the postgres role):
  - `t.ok('new house defaults household_no to its own number', ...)`.
  - `set_household_no('T2','T1')` as admin succeeds; a verified resident of `T1` then sees people on `T2` and `T1` via `people` select; a resident of `T3` sees neither.
  - `set_household_no('T2', null)` restores separation (resident of T1 sees only T1 people).
  - `t.denied` (SQLSTATE `P0001`, "admins only") for a non-admin caller.
  - `t.denied` for `set_household_no('T3','T2')` while T2 points at T1 (chain, message like `one level`), for a missing target house, and for `set_household_no('T1','T2')` when T2 already points at T1 (cycle).
  - A `fee_charges` count for a merged household equals the count before the merge (fees stay per person).
  - `house_import_info` and `person_import_info`: resident and auditor read 0 rows and `t.denied` writes (`42501`); admin reads and writes.
  - Audit row exists for `household_set`.
  - Heads: `set_house_head` as admin succeeds, sets `head_confirmed` and `head_source='committee'`, and writes a `head_set` audit row; `t.denied` for a non-admin and for a person who is on a different, unmerged house; a merged sibling site's person is accepted; null clears the head. `confirm_proposed_heads('registered_member')` confirms only that source, returns the right count, is admin-only, and leaves other sources unconfirmed. A resident and an auditor can neither read nor write `house_heads` (0 rows, writes denied), so an unconfirmed proposal is invisible to them. No path in this migration changes `household_memberships.is_primary_contact`.
  In `rls-smoke.sql` add `select 'house_import_info visible to resident (expect 0)', count(*) ...` and the same for `person_import_info`.
- [ ] **Step 2:** Run `bash scripts/db-test.sh`. Expected: FAIL (columns and functions missing).
- [ ] **Step 3: Write the migration.** `household_no` added nullable, backfilled to `house_no`, then `not null`; before-insert trigger `houses_default_household` sets it when null; replace `my_house_nos()` with `create or replace` keeping signature and SECURITY DEFINER (grants carry over); `set_household_no` enforces: caller `is_admin()`, target exists, target's own `household_no = target` (no chain), source is not itself a target of another house, and writes `log_action('household_set','houses', p_house_no, jsonb_build_object('from', old, 'to', new))`. Create the two import tables with RLS, `is_admin()` policies, grants to `authenticated`; revoke/grant execute for `set_household_no`.
- [ ] **Step 4:** Run `bash scripts/db-test.sh`. Expected: `DB TESTS PASSED`.
- [ ] **Step 5:** Commit `Add household_no, roads and admin-only import info`.

### Task 3: Migration B: voter-ID capability, voter IDs, phones table

**Files:**
- Create: `supabase/migrations/20261211000002_voter_ids_and_phones.sql`
- Modify: `supabase/tests/rls-smoke.sql`, `supabase/tests/rls-admin.sql` (section 9; add fixture user `A4`, an approved in-term `committee_member` with no capability)

**Interfaces:**
- Produces: `admin_capabilities(id uuid pk default gen_random_uuid(), user_id uuid not null references auth.users on delete cascade, capability text not null check (capability in ('voter_ids')), proposed_by uuid, approved_by uuid, approved_at timestamptz, unique (user_id, capability), check (approved_by is null or approved_by <> proposed_by))`; `has_capability(p_capability text) returns boolean` (true only if `is_admin()` and an approved row exists for `auth.uid()`); `approve_capability(p_id uuid) returns void` (caller must hold the same capability or be an admin, must differ from proposer, audited `capability_approved`); `person_identifiers(person_id uuid pk references people on delete cascade, voter_id text not null unique, origin text not null check (origin in ('roll_pdf','user_supplied')), created_at timestamptz default now())` with a before-insert/update trigger that upper-cases and strips all whitespace from `voter_id`; `person_phones(id uuid pk, person_id uuid not null references people on delete cascade, number text not null, label text not null default 'mobile' check (label in ('mobile','home','work','other')), show_in_directory boolean not null default false, share_with_household boolean not null default false, created_at, updated_at)`.
- Policies: `person_identifiers` all operations `using/with check (has_capability('voter_ids'))`. `admin_capabilities`: select for admins; insert for admins as proposer with `approved_by is null` (mirrors `committee_propose`). `person_phones`: admin-only for now; plan 3 widens it.
- Consumes: `is_admin()`, `log_action()`, `people`.

- [ ] **Step 1: Write failing tests** (section 9; bootstrap holders by direct insert as the postgres role, A1 approved by A2 and A2 by A1):
  - holder (A1) reads and inserts `person_identifiers`; `A4` (admin, no capability) reads 0 rows and `t.denied` insert (`42501` or RLS violation, whichever Postgres raises; assert the message); auditor, resident and anon read 0 and cannot write.
  - capability proposal by A1 for A4 is `approved_by null` and gives A4 no access; `approve_capability` by A1 for their own proposal fails; by A2 succeeds and A4 then reads rows; audit row exists.
  - expired-term holder (set A2's `committee_roles.term_end` to yesterday inside the test, restore after) loses access immediately.
  - `' rej 1234567 '`-style input stored as `REJ1234567`; the same ID for a second person fails with unique violation `23505`; updating a person's ID to another's fails.
  - `person_phones`: admin reads and writes; resident and auditor read 0 and cannot write; `label` check rejects `'fax'`.
  - `rls-smoke.sql` lines for all three new tables returning 0 for a resident; table-grant guard (section 0) passes unchanged.
- [ ] **Step 2:** Run `bash scripts/db-test.sh`. Expected: FAIL.
- [ ] **Step 3: Write the migration** with RLS, grants to `authenticated` (select/insert/update/delete on the three tables plus `admin_capabilities`), function execute lockdown for `has_capability` and `approve_capability`, and the normalising trigger. `has_capability` is SECURITY DEFINER with `search_path = public`.
- [ ] **Step 4:** Run `bash scripts/db-test.sh`. Expected: `DB TESTS PASSED`.
- [ ] **Step 5:** Commit `Add voter-ID capability, person_identifiers and person_phones`.

### Task 4: Seed builder from the workbooks

**Files:**
- Create: `scripts/export-roll.py`, `scripts/export-sites.py`, `scripts/build-seed.test.mjs`, `scripts/fixtures/houses.csv`, `scripts/fixtures/people.csv`, `scripts/fixtures/sites.csv`
- Modify: `scripts/build-seed.mjs` (rewrite inputs and outputs), `CLAUDE.md` (Commands section and the login decision, see Step 7)

**Interfaces:**
- `python scripts/export-roll.py <Residents_by_House_clean.xlsx> <outDir>` writes `outDir/houses.csv` (columns exactly as the workbook `Houses` sheet header) and `outDir/people.csv` (workbook `People` header).
- `python scripts/export-sites.py <site_wise_list.xlsx> <outDir>` writes `outDir/sites.csv` with columns `house_no,main_road,cross_road` taken from sheet `Sheet1` (header row is the one containing `House No`; `Address` spans three columns: main road, cross road, constant block string, so the first two map to the two road fields; blank means null).
- `node scripts/build-seed.mjs <houses.csv> <people.csv> <sites.csv> [outDir=seed-data]` writes `seed.sql` and `seed-report.txt`. No invite codes and no `invite-codes.csv` any more.
- `seed.sql` is one transaction. Per house: `houses` (house_no, plot_no, status mapped from `RWA status`: `V (vacant?)` to `vacant`, others `unknown`; labels; `needs_review`; roads from sites.csv when present), `house_import_info` (last dues year, RWA status text, RWA member names, flags). Per person: `people` with `seed_id` (`roll-<serial>` or `reg-<n>` in workbook order), age, gender, relation, `voter_roll_serial` from `Roll Sl`, `source` (`voter_roll_342` or `rwa_register_2022`), `confirmed false`; `person_import_info` (address as printed, flags, hint from any `RWA member?` text starting `Likely family`); `rwa_memberships` row only for `Yes (LM)` (type LM) and `Yes (AM)` (type AM). Proposed heads: after all people are inserted, one `insert into house_heads (house_no, person_id, source, confirmed)` with `confirmed = false` per house that gets a proposal, chosen in this order. (1) `registered_member`: the house has exactly one person with an LM membership. (2) `sole_resident`: the house lists exactly one person. (3) `roll_relations`: among the people named as the relative of at least one housemate, exactly one has an own relative who is not someone in the house, the root of the family chain (grandfather, son and grandson propose the grandfather; two independent roots give no proposal) (names compared with single-letter initials dropped, word order ignored, similarity at least 85). Any other house gets no proposal: several candidates, none, or a clash between rules 1 and 3 is reported, never guessed. The seed never sets `household_memberships.is_primary_contact`.
- `seed-report.txt` lists, as counts plus house numbers only: people with a blank or unknown house (skipped), `Yes (AM/LM)` and `Yes (member)` memberships left unrecorded, site-list houses not in the workbook, workbook houses with no road, and head proposals as counts per source plus the house numbers with no proposal (split into several candidates, none, and rule clashes).

- [ ] **Step 1: Write failing tests** in `scripts/build-seed.test.mjs` using `node --test` over the fixtures (about 6 invented houses and 8 invented people covering a quote in a name, `5/1 Sri 'Nilaya'` as address-as-printed, a blank house, an unknown house, an `AM/LM` row, a site-only house, a vacant house):
  - output contains no string `invite`; contains exactly one `begin;` and one `commit;`.
  - quotes are doubled (`O''Brien`).
  - counts: houses inserted, people inserted, skipped listed in the report, site-only house in the report.
  - `91/1`-style house text is preserved unchanged in both `houses` and `person_import_info`.
  - every `insert into people` has a matching `person_import_info` insert.
  - heads, on invented houses: one LM person gives `registered_member`; a one-person house gives `sole_resident`; a husband named as relative by his wife and children gives `roll_relations` for him; two heads-of-chain give no proposal and appear in the report as several candidates; a house with no relatives on file and several people gives none; an LM person who differs from the relation-chain head gives no proposal and is reported as a clash; initials-first and initials-last spellings of one name still match; no generated statement mentions `is_primary_contact`.
- [ ] **Step 2:** Run `node --test scripts/`. Expected: FAIL.
- [ ] **Step 3:** Implement `build-seed.mjs` (keep the existing CSV parser and `q`/`n` helpers) and the two Python exporters (header detection, read-only mode, `data_only=True`, UTF-8 CSV).
- [ ] **Step 4:** Run `node --test scripts/`. Expected: PASS.
- [ ] **Step 5:** Apply `seed.sql` generated from fixtures to a scratch Postgres with migrations A and B applied (reuse the container steps of `db-test.sh`; add a `--keep` option if needed) and run it twice. Expected: first run succeeds; second fails and `select count(*) from houses` is unchanged.
- [ ] **Step 6:** Run the real pipeline locally: `python scripts/export-roll.py seed-data/Residents_by_House_clean.corrected.xlsx seed-data` (the corrected copy with the 11 OCR-review fixes, log in `seed-data/corrections_applied.csv`; the original in Downloads is never edited or used), `python scripts/export-sites.py ~/Downloads/site_wise_list_with_address_07112025.xlsx seed-data`, then `node scripts/build-seed.mjs seed-data/houses.csv seed-data/people.csv seed-data/sites.csv`. Expected: `houses: 562, people: 688` minus the reported skips; read the report and show the user the counts.
- [ ] **Step 7:** In `CLAUDE.md`, update Commands (new seed command, `scripts/db-test.sh`) and the login line (voter-ID link with approval fallback replaces the invite-code claim, per the approved spec). Commit `Rebuild seed from workbooks; stop generating invite codes`.

### Task 5: Voter-ID and bootstrap SQL generator

**Files:**
- Create: `scripts/build-voter-id-sql.mjs`, `scripts/build-voter-id-sql.test.mjs`, `scripts/fixtures/voter_id_final.csv` (invented rows)

**Interfaces:**
- `node scripts/build-voter-id-sql.mjs <voter_id_final.csv> <managerEmail1,managerEmail2> [outDir=seed-data]` writes `outDir/voter-ids.sql`: one transaction that (a) inserts `person_identifiers (person_id, voter_id, origin)` by joining `people.voter_roll_serial` to each row's `serial`, `origin` = `user_supplied` when `status` is `manual_user`, else `roll_pdf`; (b) bootstraps `admin_capabilities` for the two emails (each approved by the other, `proposed_by null`, capability `voter_ids`) by selecting ids from `auth.users` by email. Emails are CLI arguments and never stored in the repo.
- Exits non-zero on a missing column, a non-`AAA9999999` shape, a duplicate ID, a duplicate serial, or fewer than two emails.

- [ ] **Step 1: Write failing tests** on the fixture: success case row counts and origin mapping; each failure above exits non-zero with a message that names the row number and never prints the ID; output file contains no email other than the arguments.
- [ ] **Step 2:** Run `node --test scripts/`. Expected: FAIL.
- [ ] **Step 3:** Implement the script.
- [ ] **Step 4:** Run `node --test scripts/`. Expected: PASS.
- [ ] **Step 5:** Verify against the scratch DB from Task 4: load fixture seed, load generated `voter-ids.sql`; expected `select count(*) from person_identifiers` equals the fixture row count and `has_capability('voter_ids')` is true for the first manager.
- [ ] **Step 6:** Commit `Add voter-ID and capability bootstrap SQL generator`.

### Task 6: Apply to the live Supabase project

Outward-facing: confirm with the user before each step marked (ask).

- [ ] **Step 1:** `list_migrations` on project `kdkdwvyqowxfpwpqpwxi` and compare with `supabase/migrations/`. Report any local migration missing remotely (the notices policy migration was flagged); (ask) apply the missing ones first, in order.
- [ ] **Step 2:** (ask) Apply migrations A and B with `apply_migration`; for each, rename the local file to the version Supabase records (CLAUDE.md rule) and re-run `bash scripts/db-test.sh`. Expected: still passes.
- [ ] **Step 3:** `get_advisors` (security) and report new findings on the new tables.
- [ ] **Step 4:** (ask) Ask the user to paste `seed-data/seed.sql` into the Supabase SQL editor (too large for the tools). No invite-codes file is produced any more, so there is nothing to back up. Verify with `execute_sql` counts only: houses 562, people matching the report, `person_import_info` equal to people.
- [ ] **Step 5:** Generate `voter-ids.sql` with the two admin emails, (ask) have the user paste it, then verify counts only: `person_identifiers` equals the CSV row count, 4 rows with `origin = 'user_supplied'`, `has_capability` true for the two admins (check via `admin_capabilities` count of 2 approved).
- [ ] **Step 5b:** Report head proposals as counts per source from `house_heads` (`source`, all unconfirmed). (ask) Only if the user agrees to confirm the `registered_member` heads in bulk: `confirm_proposed_heads` needs an admin `auth.uid()`, which `execute_sql` does not have, so give the user the one-line call `select confirm_proposed_heads('registered_member');` to run from an admin session (the app's admin screen or the SQL editor with the admin's JWT claims set), then verify the confirmed count. Leave `roll_relations` and `sole_resident` unconfirmed for the committee to review.
- [ ] **Step 6:** In the deployed app, sign in as an admin and open the directory: the full imported roll shows, with no phone or voter ID anywhere. Report counts and anything unexpected.
- [ ] **Step 7:** Update `README`/`supabase/tests/README.md` if setup steps changed; commit `Record applied migration versions`.

## Self-review notes

- Spec coverage for plan 1: `household_no` and merge function (Task 2), roads (Tasks 2, 4), `person_identifiers` plus capability (Task 3), `person_phones` table shell (Task 3; its resident rules and the people.phone cutover are plan 3), regenerated seed with the dropped columns (Task 4), voter-ID bulk import (Task 5), live load (Task 6). The Admin-screen control for merges and the historical dues import are not in this plan: merges are run by an admin through `set_household_no` until plan 3 adds a screen; dues need the maintainer's decision.
- Family head: proposals from the registered member, a sole resident, or the roll's relation chain are stored in the admin-only `house_heads` table as unconfirmed, with no approval power. The committee confirms them one by one (`set_house_head`) or in bulk by source (`confirm_proposed_heads`). Screens that show a head must show confirmed heads only. The spec's older line that a head set at seed time also approves requests is superseded by the "voter-ID link never sets primary contact" fix.
- Candidate merges from the workbook "Merged cells" issues are not applied; they stay a list for the committee.
