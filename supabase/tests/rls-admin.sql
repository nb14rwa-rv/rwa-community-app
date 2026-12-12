-- RLS admin-path test. Covers what rls-smoke.sql does not: maker-checker on committee roles,
-- claim moderation (reject / dispute / approve), admin and auditor table access, fees and
-- payments, audit-log integrity, and the anon role.
--
-- Run on a FRESH scratch database after auth-stub.sql and both migrations (see README.md).
-- Unlike rls-smoke.sql it asserts: any failed check raises an exception, ON_ERROR_STOP aborts,
-- and psql exits non-zero. A clean run ends with "ALL ADMIN-PATH CHECKS PASSED".
\set ON_ERROR_STOP 1

-- Table privileges deliberately come from the migrations, not from this file: the deployed Supabase
-- project gives anon/authenticated no table access by default, so the migrations must grant it.
-- anon does get schema usage on public, as it does on Supabase.
grant usage on schema public to anon;

-- ------------------------------------------------------------------ assertion helpers
create schema t;
grant usage on schema t to authenticated, anon;

create function t.ok(label text, cond boolean) returns void language plpgsql as $$
begin
  if cond is true then raise notice 'ok   %', label;
  else raise exception 'FAIL %', label; end if;
end $$;

-- Run q as the current role and require it to fail with the given SQLSTATE
-- (and, if given, a message containing msg).
create function t.denied(q text, expected text, label text, msg text default null) returns void
language plpgsql as $$
declare ok boolean := false;
begin
  begin
    execute q;
  exception when others then
    if sqlstate <> expected then
      raise exception 'FAIL %: expected SQLSTATE % but got % (%)', label, expected, sqlstate, sqlerrm;
    elsif msg is not null and sqlerrm not ilike '%' || msg || '%' then
      raise exception 'FAIL %: expected message like "%" but got "%"', label, msg, sqlerrm;
    end if;
    ok := true;
  end;
  if not ok then raise exception 'FAIL %: expected an error but it succeeded', label; end if;
  raise notice 'ok   %', label;
end $$;

create function t.rows_affected(q text) returns int language plpgsql as $$
declare n int;
begin execute q; get diagnostics n = row_count; return n; end $$;

-- ------------------------------------------------------------------ fixtures
\set A1 '''00000000-0000-0000-0000-0000000000a1'''
\set A2 '''00000000-0000-0000-0000-0000000000a2'''
\set A3 '''00000000-0000-0000-0000-0000000000a3'''
\set E0 '''00000000-0000-0000-0000-0000000000e0'''
\set B1 '''00000000-0000-0000-0000-0000000000b1'''
\set C1 '''00000000-0000-0000-0000-0000000000c1'''
\set C2 '''00000000-0000-0000-0000-0000000000c2'''
\set D0 '''00000000-0000-0000-0000-0000000000d0'''

insert into auth.users values (:A1), (:A2), (:A3), (:E0), (:B1), (:C1), (:C2), (:D0);

-- A1 secretary and A2 treasurer approve each other (direct insert = the one-off bootstrap).
-- A3 is an auditor. E0 is an approved secretary whose term ended in 2021.
insert into committee_roles (user_id, role, term_start, term_end, proposed_by, approved_by, approved_at) values
  (:A1, 'secretary', '2026-01-01', '2027-12-31', null, :A2, now()),
  (:A2, 'treasurer', '2026-01-01', '2027-12-31', null, :A1, now()),
  (:A3, 'auditor',   '2026-01-01', '2027-12-31', :A1,  :A2, now()),
  (:E0, 'secretary', '2020-01-01', '2021-12-31', :A1,  :A2, now());

insert into houses (house_no, plot_no) values ('T1', 1), ('T2', 2), ('T3', 3);
insert into house_invites values
  ('T1', encode(digest('AAAA1111', 'sha256'), 'hex')),
  ('T2', encode(digest('BBBB2222', 'sha256'), 'hex')),
  ('T3', encode(digest('CCCC3333', 'sha256'), 'hex'));
insert into people (house_no, full_name, age, gender, source, seed_id) values
  ('T1', 'Seed One',   61, 'M', 'voter_roll_342', 'T-S1'),
  ('T2', 'Seed Two',   45, 'F', 'voter_roll_342', 'T-S2'),
  ('T3', 'Seed Three', 50, 'M', 'voter_roll_342', 'T-S3');

-- ------------------------------------------------------------------ 0. table grants
-- Catches a table added without a grant (the app would get "permission denied" however good the RLS is).
\echo == 0. table grants
do $$
declare missing text; leaked text;
begin
  select string_agg(c.relname, ', ') into missing
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and not has_table_privilege('authenticated', c.oid, 'select');
  if missing is not null then raise exception 'FAIL authenticated has no SELECT on: %', missing; end if;
  select string_agg(c.relname, ', ') into leaked
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and has_table_privilege('anon', c.oid, 'select,insert,update,delete');
  if leaked is not null then raise exception 'FAIL anon has table privileges on: %', leaked; end if;
  raise notice 'ok   authenticated can reach every public table; anon has no table privileges';
end $$;

set role authenticated;

-- ------------------------------------------------------------------ 1. who counts as admin
\echo == 1. admin / auditor status
set request.jwt.claim.sub = :A1;
select t.ok('approved, in-term secretary is admin', is_admin());
set request.jwt.claim.sub = :A2;
select t.ok('approved, in-term treasurer is admin', is_admin());
set request.jwt.claim.sub = :A3;
select t.ok('auditor is not admin', not is_admin());
select t.ok('auditor is auditor', is_auditor());
set request.jwt.claim.sub = :E0;
select t.ok('expired-term role is not admin', not is_admin());
set request.jwt.claim.sub = :D0;
select t.ok('plain user is neither admin nor auditor', not is_admin() and not is_auditor());
do $$
declare r record; n bigint;
begin
  for r in select tablename from pg_tables where schemaname = 'public' loop
    execute format('select count(*) from public.%I', r.tablename) into n;  -- must not raise permission denied
  end loop;
  raise notice 'ok   a signed-in user can query every public table (RLS decides the rows)';
end $$;

-- ------------------------------------------------------------------ 2. maker-checker
\echo == 2. committee maker-checker
set request.jwt.claim.sub = :A1;
insert into committee_roles (user_id, role, term_start, term_end, proposed_by)
  values (:B1, 'committee_member', '2026-01-01', '2027-12-31', :A1);
select t.ok('admin can propose a role', exists (select 1 from committee_roles where user_id = :B1 and approved_by is null));
select t.denied($$select approve_committee_role((select id from committee_roles where user_id = '00000000-0000-0000-0000-0000000000b1'))$$,
  'P0001', 'proposer cannot approve their own proposal', 'you proposed it');
select t.denied($$insert into committee_roles (user_id, role, term_start, term_end, proposed_by)
  values ('00000000-0000-0000-0000-0000000000d0', 'president', '2026-01-01', '2027-12-31', '00000000-0000-0000-0000-0000000000a2')$$,
  '42501', 'cannot propose in someone else''s name');
select t.denied($$insert into committee_roles (user_id, role, term_start, term_end, proposed_by, approved_by, approved_at)
  values ('00000000-0000-0000-0000-0000000000d0', 'president', '2026-01-01', '2027-12-31', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2', now())$$,
  '42501', 'cannot insert a pre-approved role');
select t.ok('admin cannot update committee_roles directly (0 rows)',
  t.rows_affected($$update committee_roles set approved_by = '00000000-0000-0000-0000-0000000000a2'$$) = 0);
select t.ok('admin cannot delete committee_roles directly (0 rows)', t.rows_affected('delete from committee_roles') = 0);
select t.ok('proposal still unapproved after those attempts',
  (select approved_by from committee_roles where user_id = :B1) is null);

set request.jwt.claim.sub = :B1;
select t.ok('nominee is not admin until approved', not is_admin());
select t.ok('unapproved nominee gets no dashboard rows',
  (select count(*) from dashboard_overview()) = 0
  and (select count(*) from dashboard_collections()) = 0
  and (select count(*) from dashboard_overdue_doors()) = 0);
select t.denied($$select approve_committee_role((select id from committee_roles where user_id = '00000000-0000-0000-0000-0000000000b1'))$$,
  'P0001', 'nominee cannot approve themselves', 'admins only');
set request.jwt.claim.sub = :E0;
select t.denied($$select approve_committee_role((select id from committee_roles where user_id = '00000000-0000-0000-0000-0000000000b1'))$$,
  'P0001', 'expired admin cannot approve', 'admins only');
set request.jwt.claim.sub = :D0;
select t.denied($$insert into committee_roles (user_id, role, term_start, term_end, proposed_by)
  values ('00000000-0000-0000-0000-0000000000d0', 'president', '2026-01-01', '2027-12-31', '00000000-0000-0000-0000-0000000000d0')$$,
  '42501', 'non-admin cannot propose');
select t.ok('everyone can see the committee', (select count(*) from committee_roles) = 5);

set request.jwt.claim.sub = :A2;
select approve_committee_role((select id from committee_roles where user_id = :B1));
select t.ok('second admin approval is recorded',
  exists (select 1 from committee_roles where user_id = :B1 and approved_by = :A2 and approved_at is not null));
select t.denied($$select approve_committee_role((select id from committee_roles where user_id = '00000000-0000-0000-0000-0000000000b1'))$$,
  'P0001', 'cannot approve twice', 'already approved');
set request.jwt.claim.sub = :B1;
select t.ok('nominee is admin once approved', is_admin());

-- ------------------------------------------------------------------ 3. claim moderation
\echo == 3. claim moderation
set request.jwt.claim.sub = :C1;
reset role;
select claim_house('T2', 'bbbb2222', 'owner', 'Cee One', '9111');
set role authenticated;
set request.jwt.claim.sub = :C2;
reset role;
select claim_house('T3', 'cccc3333', 'tenant', 'Cee Two');
set role authenticated;
set request.jwt.claim.sub = :D0;
reset role;
select claim_house('T1', 'aaaa1111', 'owner', 'Dee Zero');
set role authenticated;

set request.jwt.claim.sub = :A1;
select t.ok('admin sees all claims', (select count(*) from house_claims) = 3);
select id as c1_claim from house_claims where full_name = 'Cee One' \gset
select id as c2_claim from house_claims where full_name = 'Cee Two' \gset
select id as d0_claim from house_claims where full_name = 'Dee Zero' \gset
select id as s1 from people where seed_id = 'T-S1' \gset
select id as s2 from people where seed_id = 'T-S2' \gset

set request.jwt.claim.sub = :C1;
reset role;
select t.denied($$select claim_house('T3', 'CCCC3333', 'tenant', 'Cee One again')$$, '23505', 'only one open claim per user');
set role authenticated;
select t.denied(format('select approve_claim(%L)', :'c2_claim'), 'P0001', 'unverified resident cannot approve a claim', 'not allowed');
select t.denied(format('select reject_claim(%L, ''no'')', :'c2_claim'), 'P0001', 'resident cannot reject a claim', 'admins only');
select t.ok('resident cannot see another house''s claim', (select count(*) from house_claims where house_no = 'T3') = 0);
select t.denied($$insert into house_claims (user_id, house_no, claimed_role, full_name)
  values ('00000000-0000-0000-0000-0000000000c1', 'T3', 'owner', 'sneaky')$$,
  '42501', 'claims can only be created through claim_house()');

set request.jwt.claim.sub = :A1;
select reject_claim(:'d0_claim', 'two families say they own it', true);
select t.ok('disputed claim: status, note and reviewer recorded',
  exists (select 1 from house_claims where id = :'d0_claim' and status = 'disputed'
          and review_note = 'two families say they own it' and reviewed_by = :A1 and reviewed_at is not null));
select t.ok('disputed claim marks the house disputed', (select status from houses where house_no = 'T1') = 'disputed');
select t.denied(format('select reject_claim(%L, ''again'')', :'d0_claim'), 'P0001', 'cannot reject an already handled claim', 'already handled');
select t.denied(format('select approve_claim(%L)', :'d0_claim'), 'P0001', 'cannot approve a disputed claim', 'already handled');

select reject_claim(:'c2_claim', 'not a resident');
select t.ok('plain rejection sets status', (select status from house_claims where id = :'c2_claim') = 'rejected');
select t.ok('plain rejection leaves the house status alone', (select status from houses where house_no = 'T3') = 'unknown');

select t.denied(format('select approve_claim(%L, %L)', :'c1_claim', :'s1'), 'P0001',
  'cannot attach a person row from another house', 'does not belong');
select approve_claim(:'c1_claim', :'s2');
select t.ok('approved claim links the seed person and confirms them',
  exists (select 1 from people where id = :'s2' and user_id = :C1 and confirmed));
select t.ok('first approved member becomes primary contact',
  exists (select 1 from household_memberships where person_id = :'s2' and role = 'owner' and is_primary_contact and verified_at is not null));
select t.ok('approval marks the house occupied', (select status from houses where house_no = 'T2') = 'occupied');
select t.ok('claim is approved with reviewer', exists (select 1 from house_claims where id = :'c1_claim' and status = 'approved' and reviewed_by = :A1));

-- tenant D0 and owner C2 both claim T2
reset role;
set request.jwt.claim.sub = :D0;
select claim_house('T2', 'BBBB2222', 'tenant', 'Dee Zero');
set request.jwt.claim.sub = :C2;
select claim_house('T2', 'BBBB2222', 'owner', 'Cee Two');
set role authenticated;
set request.jwt.claim.sub = :A1;
select id as d0b_claim from house_claims where full_name = 'Dee Zero' and status = 'pending' \gset
select id as c2b_claim from house_claims where full_name = 'Cee Two' and status = 'pending' \gset
select t.denied(format('select approve_claim(%L, %L)', :'d0b_claim', :'s2'), 'P0001',
  'cannot attach an already-linked person', 'already linked');

set request.jwt.claim.sub = :C1;
select t.denied(format('select approve_claim(%L)', :'c2b_claim'), 'P0001', 'primary contact cannot approve an owner claim', 'not allowed');
select t.denied(format('select approve_claim(%L)', :'d0b_claim'), 'P0001', 'primary contact cannot approve a tenant claim either', 'not allowed');
set request.jwt.claim.sub = :A1;
select approve_claim(:'d0b_claim');
select t.ok('admin can approve a tenant claim',
  exists (select 1 from household_memberships hm join people p on p.id = hm.person_id
          where p.full_name = 'Dee Zero' and hm.role = 'tenant' and not hm.is_primary_contact and hm.verified_at is not null));
select t.ok('a house has exactly one primary contact',
  (select count(*) from household_memberships where house_no = 'T2' and is_primary_contact and valid_to is null) = 1);
set request.jwt.claim.sub = :D0;
select t.ok('approved tenant now sees their household', (select count(*) from people where house_no = 'T2') = 2);

-- ------------------------------------------------------------------ 3b. write lockdown
\echo == 3b. write lockdown (only admins write)
-- C1 is a linked resident and the primary contact of T2; E0 has no people row.
set request.jwt.claim.sub = :C1;
select t.ok('lockdown: resident cannot edit own phone (RLS filters to 0 rows)',
  t.rows_affected($$update people set phone = '1' where user_id = auth.uid()$$) = 0);
select t.ok('lockdown: resident cannot edit show_phone (0 rows)',
  t.rows_affected($$update people set show_phone = true where user_id = auth.uid()$$) = 0);
select t.ok('lockdown: own phone value unchanged',
  (select phone from people where user_id = auth.uid()) is distinct from '1');
select t.ok('lockdown: resident cannot delete people (0 rows)',
  t.rows_affected($$delete from people where user_id = auth.uid()$$) = 0);
select t.denied($$select claim_house('T1', 'AAAA1111', 'owner', 'x')$$, '42501', 'lockdown: resident cannot call claim_house');
select t.denied($$insert into notices (title, body) values ('x', 'y')$$, '42501', 'lockdown: resident cannot insert notices');
select t.denied($$insert into house_claims (user_id, house_no, claimed_role, full_name)
  values ('00000000-0000-0000-0000-0000000000c1', 'T3', 'owner', 'sneaky')$$, '42501', 'lockdown: resident cannot insert house_claims');
select t.denied(format('select approve_claim(%L)', :'c2b_claim'), 'P0001', 'lockdown: primary contact cannot approve a pending claim', 'not allowed');
select t.denied(format('select reject_claim(%L, ''no'')', :'c2b_claim'), 'P0001', 'lockdown: primary contact cannot reject a claim', 'admins only');
set request.jwt.claim.sub = :E0;
select t.ok('lockdown: unlinked user cannot update people (0 rows)',
  t.rows_affected($$update people set phone = '1'$$) = 0);
select t.denied($$select claim_house('T1', 'AAAA1111', 'owner', 'x')$$, '42501', 'lockdown: unlinked user cannot call claim_house');
select t.denied($$insert into notices (title, body) values ('x', 'y')$$, '42501', 'lockdown: unlinked user cannot insert notices');
select t.denied($$insert into house_claims (user_id, house_no, claimed_role, full_name)
  values ('00000000-0000-0000-0000-0000000000e0', 'T3', 'owner', 'sneaky')$$, '42501', 'lockdown: unlinked user cannot insert house_claims');

-- ------------------------------------------------------------------ 4. admin access, fees, payments
\echo == 4. admin tables, fees and payments
set request.jwt.claim.sub = :A1;
select t.ok('admin reads invite hashes', (select count(*) from house_invites) = 3);
select t.ok('admin reads age and gender', (select count(*) from people where age is not null) = 3);
select t.ok('admin can edit houses', t.rows_affected($$update houses set needs_review = true where house_no = 'T3'$$) = 1);
select t.ok('admin sees the directory without living in a house', (select count(*) from directory()) = 2);

insert into fee_charges (person_id, house_no, fee_type, year, amount)
  select id, 'T2', 'subscription', 2026, 1000 from people where house_no = 'T2';
select t.denied($$insert into payments (charge_id, amount, method, paid_on)
  select id, 500, 'cash', current_date from fee_charges limit 1$$, '23514', 'cash payment needs a receipt photo');
select t.denied($$insert into payments (charge_id, amount, method, reference, paid_on)
  select id, 0, 'upi', 'x', current_date from fee_charges limit 1$$, '23514', 'payment amount must be positive');
insert into payments (charge_id, amount, method, reference, paid_on, recorded_by)
  select fc.id, 1000, 'upi', 'RWA-T2-O-2026', current_date, auth.uid()
  from fee_charges fc join people p on p.id = fc.person_id where p.full_name = 'Seed Two';
insert into payments (charge_id, amount, method, receipt_photo_path, paid_on, recorded_by)
  select fc.id, 500, 'cash', 'receipts/t2-dee.jpg', current_date, auth.uid()
  from fee_charges fc join people p on p.id = fc.person_id where p.full_name = 'Dee Zero';
select t.ok('admin updates a fee rate', t.rows_affected($$update fee_rates set amount = 1200 where fee_type = 'subscription' and year = 2027$$) = 1);
insert into notices (title, body, created_by) values ('AGM', 'Sunday 10am', auth.uid());

set request.jwt.claim.sub = :C1;
select t.ok('resident cannot read fee charges', (select count(*) from fee_charges) = 0);
select t.ok('resident cannot read payments', (select count(*) from payments) = 0);
select t.ok('resident cannot read fee rates', (select count(*) from fee_rates) = 0);
select t.ok('my_fee_status: fully paid shows paid', (select paid from my_fee_status() where full_name = 'Seed Two'));
select t.ok('my_fee_status: part payment shows unpaid', not (select paid from my_fee_status() where full_name = 'Dee Zero'));
select t.ok('my_fee_status returns no amount column', pg_get_function_result('my_fee_status'::regproc) !~* 'amount');
select t.ok('resident cannot update fee rates (0 rows)', t.rows_affected($$update fee_rates set amount = 1$$) = 0);
select t.denied($$insert into fee_rates values ('membership', 2031, 1)$$, '42501', 'resident cannot insert fee rates');
select t.denied($$insert into notices (title, body) values ('x', 'y')$$, '42501', 'resident cannot post notices');
select t.ok('verified resident can read notices', (select count(*) from notices) = 1);
set request.jwt.claim.sub = :C2;
select t.ok('signed-in user who is not a verified resident cannot read notices', (select count(*) from notices) = 0);
set request.jwt.claim.sub = :C1;
select t.denied($$insert into houses (house_no) values ('HACK')$$, '42501', 'resident cannot add houses');
select t.denied($$insert into people (full_name) values ('Ghost')$$, '42501', 'resident cannot add people');
select t.denied($$insert into household_memberships (house_no, person_id, role)
  select 'T3', id, 'owner' from people limit 1$$, '42501', 'resident cannot create memberships');
select t.ok('resident cannot update houses (0 rows)', t.rows_affected($$update houses set status = 'vacant'$$) = 0);
select t.ok('resident cannot change own confirmed flag (0 rows)', t.rows_affected($$update people set confirmed = false where user_id = auth.uid()$$) = 0);
select t.ok('resident cannot unlink own account (0 rows)', t.rows_affected($$update people set user_id = null where user_id = auth.uid()$$) = 0);
select t.ok('resident cannot change own source (0 rows)', t.rows_affected($$update people set source = 'self' where user_id = auth.uid()$$) = 0);

set request.jwt.claim.sub = :A1;
insert into payments (charge_id, amount, method, reference, paid_on, recorded_by)
  select fc.id, 500, 'upi', 'RWA-T2-T-2026', current_date, auth.uid()
  from fee_charges fc join people p on p.id = fc.person_id where p.full_name = 'Dee Zero';
set request.jwt.claim.sub = :C1;
select t.ok('my_fee_status: part payments add up to paid', (select paid from my_fee_status() where full_name = 'Dee Zero'));

-- ------------------------------------------------------------------ 5. auditor
\echo == 5. auditor
set request.jwt.claim.sub = :A3;
select t.ok('auditor reads fee charges', (select count(*) from fee_charges) = 2);
select t.ok('auditor reads payments', (select count(*) from payments) = 3);
select t.ok('auditor reads fee rates', (select count(*) from fee_rates) > 0);
select t.ok('auditor reads the audit log', (select count(*) from audit_log) > 0);
select t.ok('auditor reads notices', (select count(*) from notices) = 1);
select t.ok('auditor cannot read people (age data stays private)', (select count(*) from people) = 0);
select t.ok('auditor cannot read invite hashes', (select count(*) from house_invites) = 0);
select t.ok('auditor cannot read claims', (select count(*) from house_claims) = 0);
select t.ok('auditor gets an empty directory', (select count(*) from directory()) = 0);
select t.denied($$insert into payments (amount, method, reference, paid_on) values (100, 'upi', 'x', current_date)$$, '42501', 'auditor cannot record payments');
select t.denied(format('insert into fee_charges (person_id, house_no, fee_type, year, amount) values (%L, ''T2'', ''membership'', 2026, 1000)', :'s2'),
  '42501', 'auditor cannot create charges');
select t.ok('auditor cannot update fee rates (0 rows)', t.rows_affected('update fee_rates set amount = 1') = 0);
select t.denied(format('select approve_claim(%L)', :'c2b_claim'), 'P0001', 'auditor cannot approve claims', 'not allowed');
select t.denied(format('select reject_claim(%L, ''no'')', :'c2b_claim'), 'P0001', 'auditor cannot reject claims', 'admins only');

-- ------------------------------------------------------------------ 5b. committee dashboard
\echo == 5b. committee dashboard
set request.jwt.claim.sub = :A1;
select t.ok('dashboard_overview: one row, doors and members match the tables',
  (select count(*) from dashboard_overview()) = 1
  and (select doors_total from dashboard_overview()) = (select count(*) from houses)
  and (select members_lm + members_am from dashboard_overview()) = (select count(*) from rwa_memberships where ended_on is null));
select t.ok('dashboard_overview: door statuses add up',
  (select doors_occupied + doors_vacant + doors_unknown + doors_disputed from dashboard_overview()) = (select count(*) from houses));
select t.ok('dashboard_collections totals match active-member subscription charges and payments',
  (select coalesce(sum(charged), 0) from dashboard_collections())
    = (select count(*) from fee_charges fc where fc.fee_type = 'subscription'
         and exists (select 1 from rwa_memberships m where m.person_id = fc.person_id and m.house_no = fc.house_no and m.ended_on is null))
  and (select coalesce(sum(paid), 0) from dashboard_collections())
    = (select count(*) from fee_charges fc where fc.fee_type = 'subscription'
         and exists (select 1 from rwa_memberships m where m.person_id = fc.person_id and m.house_no = fc.house_no and m.ended_on is null)
         and coalesce((select sum(amount) from payments pay where pay.charge_id = fc.id), 0) >= fc.amount));
-- an unpaid 2022 subscription charge for an active member makes the overdue list non-empty
insert into rwa_memberships (person_id, house_no, type, registered_on)
  select id, house_no, 'LM', '2020-01-01' from people where full_name = 'Seed One';
insert into fee_charges (person_id, house_no, fee_type, year, amount)
  select person_id, house_no, 'subscription', 2022, 500
  from rwa_memberships where ended_on is null order by house_no limit 1;
select house_no as od_house from rwa_memberships where ended_on is null order by house_no limit 1 \gset
select t.ok('dashboard_overdue_doors lists the door with 2022 owed',
  exists (select 1 from dashboard_overdue_doors() where house_no = :'od_house' and 2022 = any(owed_years)));
select t.ok('dashboard_overdue_doors years stay inside 2021..2024',
  not exists (select 1 from dashboard_overdue_doors(), unnest(owed_years) y where y not between 2021 and 2024));
select t.ok('dashboard_overdue_doors total_doors equals the row count under the limit',
  (select min(total_doors) = count(*) and max(total_doors) = count(*) from dashboard_overdue_doors()));
select t.ok('dashboard_overdue_doors(1) returns one row, total_doors unchanged',
  (select count(*) from dashboard_overdue_doors(1)) = 1
  and (select total_doors from dashboard_overdue_doors(1)) = (select count(*) from dashboard_overdue_doors()));
set request.jwt.claim.sub = :A3;
select t.ok('auditor gets no dashboard_overview rows', (select count(*) from dashboard_overview()) = 0);
select t.ok('auditor gets no dashboard_collections rows', (select count(*) from dashboard_collections()) = 0);
select t.ok('auditor gets no dashboard_overdue_doors rows', (select count(*) from dashboard_overdue_doors()) = 0);
set request.jwt.claim.sub = :C1;
select t.ok('resident gets no dashboard_overview rows', (select count(*) from dashboard_overview()) = 0);
select t.ok('resident gets no dashboard_collections rows', (select count(*) from dashboard_collections()) = 0);
select t.ok('resident gets no dashboard_overdue_doors rows', (select count(*) from dashboard_overdue_doors()) = 0);

-- ------------------------------------------------------------------ 6. audit log integrity
\echo == 6. audit log
set request.jwt.claim.sub = :A1;
select t.ok('admin reads the audit log', (select count(*) from audit_log) > 0);
select t.ok('audit log recorded the dispute', exists (select 1 from audit_log where action = 'claim_disputed' and actor = :A1));
select t.denied($$insert into audit_log (action) values ('forged')$$, '42501', 'admin cannot insert audit rows directly');
select t.ok('admin cannot update audit rows (0 rows)', t.rows_affected($$update audit_log set action = 'x'$$) = 0);
select t.ok('admin cannot delete audit rows (0 rows)', t.rows_affected('delete from audit_log') = 0);
select t.denied($$select log_action('forged', 'x', 'y')$$, '42501', 'log_action is not callable by signed-in users');
set request.jwt.claim.sub = :C1;
select t.ok('resident cannot read the audit log', (select count(*) from audit_log) = 0);

-- ------------------------------------------------------------------ 7. anon
\echo == 7. anon role
reset role;
set role anon;
set request.jwt.claim.sub = '';
do $$
declare r record; n bigint;
begin
  for r in select tablename from pg_tables where schemaname = 'public' loop
    begin
      execute format('select count(*) from public.%I', r.tablename) into n;
      if n <> 0 then raise exception 'FAIL anon can read % rows of %', n, r.tablename; end if;
    exception when insufficient_privilege then null;  -- denied outright is fine
    end;
  end loop;
  raise notice 'ok   anon reads nothing from any public table';
end $$;
select t.denied($$insert into notices (title, body) values ('x', 'y')$$, '42501', 'anon cannot insert notices');
select t.denied($$insert into houses (house_no) values ('HACK')$$, '42501', 'anon cannot insert houses');
select t.denied($$select claim_house('T1', 'AAAA1111', 'owner', 'anon')$$, '42501', 'anon cannot call claim_house');
select t.denied($$select directory()$$, '42501', 'anon cannot call directory');
select t.denied($$select is_admin()$$, '42501', 'anon cannot call is_admin');
select t.denied($$select log_action('forged', 'x', 'y')$$, '42501', 'anon cannot call log_action');

reset role;

-- ------------------------------------------------------------------ 8. households, roads, import info, family head
\echo == 8. households, import info, family head
-- Own fixtures (U1..U4) so earlier sections' state does not matter. Set up as the postgres role.
\set R1 '''00000000-0000-0000-0000-0000000000f1'''
\set R3 '''00000000-0000-0000-0000-0000000000f3'''
insert into auth.users values (:R1), (:R3);
insert into houses (house_no, plot_no) values ('U1', 101), ('U2', 102), ('U3', 103), ('U4', 104);
insert into people (house_no, user_id, full_name, source, confirmed, seed_id) values
  ('U1', :R1, 'Uno One',   'self', true, 'U-P1'),
  ('U2', null, 'Uno Two',  'self', true, 'U-P2'),
  ('U3', :R3, 'Uno Three', 'self', true, 'U-P3'),
  ('U4', null, 'Uno Four', 'self', true, 'U-P4');
select id as pu1 from people where seed_id = 'U-P1' \gset
select id as pu2 from people where seed_id = 'U-P2' \gset
select id as pu3 from people where seed_id = 'U-P3' \gset
select id as pu4 from people where seed_id = 'U-P4' \gset
insert into household_memberships (house_no, person_id, role, is_primary_contact, verified_by, verified_at) values
  ('U1', :'pu1', 'owner', false, :A1, now()),
  ('U3', :'pu3', 'owner', false, :A1, now());
insert into fee_charges (person_id, house_no, fee_type, year, amount) values
  (:'pu1', 'U1', 'subscription', 2026, 1000),
  (:'pu2', 'U2', 'subscription', 2026, 1000);
insert into house_import_info (house_no, last_dues_year, rwa_status, rwa_members, flags) values ('U1', '2024', 'LM', 'Uno One', 'x');
insert into person_import_info (person_id, address_as_printed, flags, hint) values (:'pu1', 'No 101, Test Road', 'f', 'h');

set role authenticated;
set request.jwt.claim.sub = :A1;
select t.ok('new house defaults household_no to its own number',
  (select count(*) from houses where house_no in ('U1','U2','U3','U4') and household_no = house_no) = 4);
select t.ok('roads default to null', (select count(*) from houses where house_no = 'U1' and main_road is null and cross_road is null) = 1);
select count(*) as pc_before from household_memberships where is_primary_contact \gset
select count(*) as fc_before from fee_charges where house_no in ('U1','U2') \gset

-- household merge
select set_household_no('U2', 'U1');
select t.ok('set_household_no points the site at the target', (select household_no from houses where house_no = 'U2') = 'U1');
select t.ok('fee charges stay per person across a merge',
  (select count(*) from fee_charges where house_no in ('U1','U2')) = :fc_before);
select t.ok('household_set is audited',
  exists (select 1 from audit_log where action = 'household_set' and target_id = 'U2' and actor = :A1
          and detail->>'from' = 'U2' and detail->>'to' = 'U1'));
set request.jwt.claim.sub = :R1;
select t.ok('verified resident of U1 sees people on U1 and U2',
  (select count(*) from people where house_no in ('U1','U2')) = 2);
select t.ok('resident cannot change household_no directly (0 rows)',
  t.rows_affected($$update houses set household_no = 'U1' where house_no = 'U3'$$) = 0);
set request.jwt.claim.sub = :R3;
select t.ok('resident of U3 sees neither U1 nor U2 people',
  (select count(*) from people where house_no in ('U1','U2')) = 0);

set request.jwt.claim.sub = :A1;
select set_household_no('U2', null);
select t.ok('null resets household_no to own number', (select household_no from houses where house_no = 'U2') = 'U2');
set request.jwt.claim.sub = :R1;
select t.ok('after reset the resident of U1 sees only U1 people',
  (select count(*) from people where house_no in ('U1','U2')) = 1);
select t.denied($$select set_household_no('U2', 'U1')$$, 'P0001', 'resident cannot merge households', 'admins only');
set request.jwt.claim.sub = :A3;
select t.denied($$select set_household_no('U2', 'U1')$$, 'P0001', 'auditor cannot merge households', 'admins only');

set request.jwt.claim.sub = :A1;
select set_household_no('U2', 'U1');
select t.denied($$select set_household_no('U3', 'U2')$$, 'P0001', 'cannot chain onto a site that is itself merged', 'one level');
select t.denied($$select set_household_no('U3', 'NOPE')$$, 'P0001', 'target house must exist', 'not found');
select t.denied($$select set_household_no('NOPE', 'U1')$$, 'P0001', 'source house must exist', 'not found');
select t.denied($$select set_household_no('U1', 'U2')$$, 'P0001', 'cannot create a cycle', 'merged');

select t.denied($$select set_household_no('U1', 'U3')$$, 'P0001', 'cannot merge a site that others are merged into', 'reset those first');
set request.jwt.claim.sub = :R1;
select t.ok('my_fee_status covers sibling sites of a merged household',
  exists (select 1 from my_fee_status() where house_no = 'U2') and exists (select 1 from my_fee_status() where house_no = 'U1'));
select t.ok('my_fee_status exposes no amount column',
  pg_get_function_result('my_fee_status'::regproc) !~* 'amount'
  and not exists (select 1 from jsonb_object_keys(to_jsonb((select f from my_fee_status() f limit 1))) k where k ~* 'amount'));
set request.jwt.claim.sub = :A1;
-- admin-only import info
set request.jwt.claim.sub = :R1;
select t.ok('resident reads no house_import_info', (select count(*) from house_import_info) = 0);
select t.ok('resident reads no person_import_info', (select count(*) from person_import_info) = 0);
select t.denied($$insert into house_import_info (house_no) values ('U3')$$, '42501', 'resident cannot write house_import_info');
select t.denied($$insert into person_import_info (person_id) values (gen_random_uuid())$$, '42501', 'resident cannot write person_import_info');
select t.ok('resident cannot update house_import_info (0 rows)', t.rows_affected($$update house_import_info set flags = 'z'$$) = 0);
select t.ok('resident cannot delete person_import_info (0 rows)', t.rows_affected('delete from person_import_info') = 0);
set request.jwt.claim.sub = :A3;
select t.ok('auditor reads no house_import_info', (select count(*) from house_import_info) = 0);
select t.ok('auditor reads no person_import_info', (select count(*) from person_import_info) = 0);
select t.denied($$insert into house_import_info (house_no) values ('U3')$$, '42501', 'auditor cannot write house_import_info');
select t.denied($$insert into person_import_info (person_id) values (gen_random_uuid())$$, '42501', 'auditor cannot write person_import_info');
set request.jwt.claim.sub = :A1;
select t.ok('admin reads house_import_info', (select count(*) from house_import_info) = 1);
select t.ok('admin reads person_import_info', (select count(*) from person_import_info) = 1);
insert into house_import_info (house_no, flags) values ('U3', 'new');
insert into person_import_info (person_id, hint) values (:'pu3', 'new');
select t.ok('admin updates house_import_info', t.rows_affected($$update house_import_info set flags = 'upd' where house_no = 'U3'$$) = 1);
select t.ok('admin deletes person_import_info', t.rows_affected(format('delete from person_import_info where person_id = %L', :'pu3')) = 1);

-- family head (display only, admin-only table house_heads)
select t.ok('houses has no head_* columns left',
  not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'houses' and column_name like 'head\_%'));
select t.ok('no heads to start', (select count(*) from house_heads) = 0);
select set_house_head('U1', :'pu1');
select t.ok('set_house_head records person, source committee and confirmed',
  exists (select 1 from house_heads where house_no = 'U1' and person_id = :'pu1' and source = 'committee' and confirmed));
select t.ok('head_set is audited', exists (select 1 from audit_log where action = 'head_set' and target_id = 'U1' and actor = :A1));
select set_house_head('U1', :'pu2');
select t.ok('a person on a merged sibling site is accepted (upsert replaces the row)',
  (select count(*) from house_heads where house_no = 'U1') = 1
  and exists (select 1 from house_heads where house_no = 'U1' and person_id = :'pu2'));
select t.denied(format('select set_house_head(''U1'', %L)', :'pu3'), 'P0001', 'person on a different, unmerged house is refused', 'household');
select t.denied(format('select set_house_head(''NOPE'', %L)', :'pu1'), 'P0001', 'house must exist', 'not found');
select set_house_head('U1', null);
select t.ok('null clears the head', not exists (select 1 from house_heads where house_no = 'U1'));

-- unconfirmed proposals must be invisible to residents: seed as the postgres role (as the importer would)
reset role;
insert into house_heads (house_no, person_id, source) values
  ('U1', :'pu1', 'registered_member'), ('U3', :'pu3', 'registered_member'), ('U4', :'pu4', 'roll_relations');
set role authenticated;
set request.jwt.claim.sub = :R1;
select t.ok('resident reads no house_heads (unconfirmed proposals hidden)', (select count(*) from house_heads) = 0);
select t.denied($$insert into house_heads (house_no, person_id, source) values ('U2', gen_random_uuid(), 'committee')$$, '42501', 'resident cannot write house_heads');
select t.ok('resident cannot update house_heads (0 rows)', t.rows_affected($$update house_heads set confirmed = true$$) = 0);
select t.ok('resident cannot delete house_heads (0 rows)', t.rows_affected('delete from house_heads') = 0);
select t.denied(format('select set_house_head(''U1'', %L)', :'pu1'), 'P0001', 'resident cannot set a head', 'admins only');
select t.denied($$select confirm_proposed_heads('registered_member')$$, 'P0001', 'resident cannot confirm heads', 'admins only');
set request.jwt.claim.sub = :A3;
select t.ok('auditor reads no house_heads', (select count(*) from house_heads) = 0);
select t.denied($$insert into house_heads (house_no, person_id, source) values ('U2', gen_random_uuid(), 'committee')$$, '42501', 'auditor cannot write house_heads');
select t.ok('auditor cannot update house_heads (0 rows)', t.rows_affected($$update house_heads set confirmed = true$$) = 0);
select t.denied(format('select set_house_head(''U1'', %L)', :'pu1'), 'P0001', 'auditor cannot set a head', 'admins only');
select t.denied($$select confirm_proposed_heads('registered_member')$$, 'P0001', 'auditor cannot confirm heads', 'admins only');
set request.jwt.claim.sub = :A1;
select t.ok('admin reads the proposals', (select count(*) from house_heads) = 3);
select t.denied($$select confirm_proposed_heads('bogus')$$, 'P0001', 'unknown source raises', 'unknown head source');
select t.ok('confirm_proposed_heads returns the count for that source', confirm_proposed_heads('registered_member') = 2);
select t.ok('confirmed only the requested source',
  (select count(*) from house_heads where house_no in ('U1','U3') and confirmed) = 2
  and not (select confirmed from house_heads where house_no = 'U4'));
select t.ok('confirm is idempotent (0 the second time)', confirm_proposed_heads('registered_member') = 0);
select t.ok('heads_confirmed is audited', exists (select 1 from audit_log where action = 'heads_confirmed' and actor = :A1));
reset role;
delete from people where id = :'pu4';
select t.ok('deleting a person removes their house_heads row', not exists (select 1 from house_heads where house_no = 'U4'));
set role authenticated;
set request.jwt.claim.sub = :A1;

-- the head never touches is_primary_contact
select t.ok('no primary contact was created or changed by any head or household function',
  (select count(*) from household_memberships where is_primary_contact) = :pc_before
  and not exists (select 1 from household_memberships where house_no like 'U_' and is_primary_contact));
select t.ok('head and household functions never reference is_primary_contact',
  not exists (select 1 from pg_proc
              where proname in ('set_household_no', 'set_house_head', 'confirm_proposed_heads', 'houses_default_household')
                and prosrc ilike '%is_primary_contact%'));

-- anon
reset role;
set role anon;
set request.jwt.claim.sub = '';
select t.denied($$select set_household_no('U2', 'U1')$$, '42501', 'anon cannot call set_household_no');
select t.denied($$select set_house_head('U1', null)$$, '42501', 'anon cannot call set_house_head');
select t.denied($$select confirm_proposed_heads('registered_member')$$, '42501', 'anon cannot call confirm_proposed_heads');
select t.denied($$select count(*) from house_import_info$$, '42501', 'anon cannot read house_import_info');

reset role;

-- ------------------------------------------------------------------ 9. voter-ID capability, voter IDs, phones
\echo == 9. voter IDs, capability, phones
-- A4 is an approved, in-term committee_member with no capability. Synthetic IDs only.
\set A4 '''00000000-0000-0000-0000-0000000000a4'''
insert into auth.users values (:A4);
insert into committee_roles (user_id, role, term_start, term_end, proposed_by, approved_by, approved_at) values
  (:A4, 'committee_member', '2026-01-01', '2027-12-31', :A1, :A2, now());
-- bootstrap holders by direct insert as the postgres role: A1 approved by A2, A2 approved by A1
insert into admin_capabilities (user_id, capability, proposed_by, approved_by, approved_at) values
  (:A1, 'voter_ids', null, :A2, now()),
  (:A2, 'voter_ids', null, :A1, now());
insert into houses (house_no, plot_no) values ('V1', 201);
insert into people (house_no, full_name, source, seed_id) values
  ('V1', 'Vee One', 'self', 'V-P1'), ('V1', 'Vee Two', 'self', 'V-P2');
select id as pv1 from people where seed_id = 'V-P1' \gset
select id as pv2 from people where seed_id = 'V-P2' \gset

set role authenticated;
set request.jwt.claim.sub = :A1;
select t.ok('has_capability: holder', has_capability('voter_ids'));
insert into person_identifiers (person_id, voter_id, origin) values (:'pv1', ' rej 1234567 ', 'roll_pdf');
select t.ok('holder reads person_identifiers', (select count(*) from person_identifiers) = 1);
select t.ok('voter id stored upper case without spaces', (select voter_id from person_identifiers where person_id = :'pv1') = 'REJ1234567');
select t.denied(format('insert into person_identifiers (person_id, voter_id, origin) values (%L, ''rej1234567'', ''user_supplied'')', :'pv2'),
  '23505', 'same voter id for a second person is refused');
insert into person_identifiers (person_id, voter_id, origin) values (:'pv2', 'REJ7654321', 'user_supplied');
select t.denied(format('update person_identifiers set voter_id = ''rej 1234567'' where person_id = %L', :'pv2'),
  '23505', 'updating a voter id to another person''s is refused');
select t.denied(format('insert into person_identifiers (person_id, voter_id, origin) values (%L, ''X1'', ''guess'')', gen_random_uuid()),
  '23514', 'origin check rejects unknown values');

-- A4: admin without the capability
set request.jwt.claim.sub = :A4;
select t.ok('A4 is admin', is_admin());
select t.ok('A4 lacks the capability', not has_capability('voter_ids'));
select t.ok('admin without capability reads 0 person_identifiers', (select count(*) from person_identifiers) = 0);
select t.denied(format('insert into person_identifiers (person_id, voter_id, origin) values (%L, ''REJ0000001'', ''roll_pdf'')', :'pv1'),
  '42501', 'admin without capability cannot insert a voter id', 'row-level security');
select t.ok('admin without capability cannot update voter ids (0 rows)',
  t.rows_affected($$update person_identifiers set origin = 'roll_pdf'$$) = 0);
select t.ok('admin without capability cannot delete voter ids (0 rows)', t.rows_affected('delete from person_identifiers') = 0);
select t.denied($$insert into admin_capabilities (user_id, capability, proposed_by, approved_by, approved_at)
  values ('00000000-0000-0000-0000-0000000000a4', 'voter_ids', '00000000-0000-0000-0000-0000000000a4', '00000000-0000-0000-0000-0000000000a1', now())$$,
  '42501', 'cannot self-grant a pre-approved capability', 'row-level security');
select t.denied($$insert into admin_capabilities (user_id, capability, proposed_by)
  values ('00000000-0000-0000-0000-0000000000a4', 'voter_ids', '00000000-0000-0000-0000-0000000000a1')$$,
  '42501', 'cannot propose a capability in someone else''s name', 'row-level security');
select t.ok('admin cannot update admin_capabilities directly (0 rows)',
  t.rows_affected($$update admin_capabilities set approved_by = '00000000-0000-0000-0000-0000000000a2', approved_at = now() where user_id = '00000000-0000-0000-0000-0000000000a4'$$) = 0);
select t.denied(format('select approve_capability(%L)', gen_random_uuid()), 'P0001', 'unknown capability id is refused', 'not found');

-- maker-checker on the capability itself
set request.jwt.claim.sub = :A1;
insert into admin_capabilities (user_id, capability, proposed_by) values (:A4, 'voter_ids', :A1);
select t.ok('proposal is unapproved', exists (select 1 from admin_capabilities where user_id = :A4 and approved_by is null));
select id as cap_a4 from admin_capabilities where user_id = :A4 \gset
select t.denied(format('select approve_capability(%L)', :'cap_a4'), 'P0001', 'proposer cannot approve their own capability proposal', 'you proposed it');
set request.jwt.claim.sub = :A4;
select t.ok('pending proposal gives A4 no capability', not has_capability('voter_ids'));
select t.ok('pending proposal gives A4 no rows', (select count(*) from person_identifiers) = 0);
select t.denied(format('select approve_capability(%L)', :'cap_a4'), 'P0001', 'nominee cannot approve their own capability', 'yourself');
set request.jwt.claim.sub = :A3;
select t.denied(format('select approve_capability(%L)', :'cap_a4'), 'P0001', 'auditor cannot approve a capability', 'admins only');
set request.jwt.claim.sub = :C1;
select t.denied(format('select approve_capability(%L)', :'cap_a4'), 'P0001', 'resident cannot approve a capability', 'admins only');
set request.jwt.claim.sub = :A2;
select approve_capability(:'cap_a4');
select t.ok('second admin approval is recorded',
  exists (select 1 from admin_capabilities where id = :'cap_a4' and approved_by = :A2 and approved_at is not null));
select t.ok('capability_approved is audited',
  exists (select 1 from audit_log where action = 'capability_approved' and target_id = :'cap_a4' and actor = :A2));
select t.ok('no voter id appears in any audit row',
  not exists (select 1 from audit_log where detail::text ilike '%REJ%' or target_id ilike '%REJ%'));
select t.denied(format('select approve_capability(%L)', :'cap_a4'), 'P0001', 'cannot approve twice', 'already approved');
set request.jwt.claim.sub = :A4;
select t.ok('A4 now holds the capability', has_capability('voter_ids'));
select t.ok('A4 now reads voter ids', (select count(*) from person_identifiers) = 2);

-- term-aware: an ended term loses access at once, capability row notwithstanding
reset role;
update committee_roles set term_end = current_date - 1 where user_id = :A2;
set role authenticated;
set request.jwt.claim.sub = :A2;
select t.ok('expired-term holder is not admin', not is_admin());
select t.ok('expired-term holder gets no dashboard rows',
  (select count(*) from dashboard_overview()) = 0
  and (select count(*) from dashboard_collections()) = 0
  and (select count(*) from dashboard_overdue_doors()) = 0);
select t.ok('expired-term holder fails has_capability', not has_capability('voter_ids'));
select t.ok('expired-term holder reads 0 voter ids', (select count(*) from person_identifiers) = 0);
select t.denied(format('insert into person_identifiers (person_id, voter_id, origin) values (%L, ''REJ0000002'', ''roll_pdf'')', :'pv1'),
  '42501', 'expired-term holder cannot write voter ids', 'row-level security');
select t.denied(format('select approve_capability(%L)', gen_random_uuid()), 'P0001', 'expired-term holder cannot approve capabilities', 'admins only');
reset role;
update committee_roles set term_end = '2027-12-31' where user_id = :A2;
set role authenticated;
select t.ok('restored holder has access again', has_capability('voter_ids') and (select count(*) from person_identifiers) = 2);

-- an auditor holding an approved capability row still gets nothing
reset role;
insert into admin_capabilities (user_id, capability, proposed_by, approved_by, approved_at)
  values (:A3, 'voter_ids', :A1, :A2, now());
set role authenticated;
set request.jwt.claim.sub = :A3;
select t.ok('auditor with a capability row fails has_capability', not has_capability('voter_ids'));
select t.ok('auditor reads 0 voter ids', (select count(*) from person_identifiers) = 0);
select t.ok('auditor reads no admin_capabilities', (select count(*) from admin_capabilities) = 0);
select t.denied(format('insert into person_identifiers (person_id, voter_id, origin) values (%L, ''REJ0000003'', ''roll_pdf'')', :'pv1'),
  '42501', 'auditor cannot write voter ids', 'row-level security');

-- resident
set request.jwt.claim.sub = :R1;
select t.ok('resident reads 0 voter ids', (select count(*) from person_identifiers) = 0);
select t.ok('resident reads no admin_capabilities', (select count(*) from admin_capabilities) = 0);
select t.denied(format('insert into person_identifiers (person_id, voter_id, origin) values (%L, ''REJ0000004'', ''user_supplied'')', :'pv1'),
  '42501', 'resident cannot write voter ids', 'row-level security');
select t.ok('resident cannot update voter ids (0 rows)', t.rows_affected($$update person_identifiers set origin = 'roll_pdf'$$) = 0);
select t.ok('resident cannot delete voter ids (0 rows)', t.rows_affected('delete from person_identifiers') = 0);
select t.denied($$insert into admin_capabilities (user_id, capability, proposed_by)
  values ('00000000-0000-0000-0000-0000000000f1', 'voter_ids', '00000000-0000-0000-0000-0000000000f1')$$,
  '42501', 'resident cannot propose a capability', 'row-level security');
select t.ok('resident fails has_capability', not has_capability('voter_ids'));

-- phones: admin-only for now
set request.jwt.claim.sub = :A1;
insert into person_phones (person_id, number) values (:'pv1', '9000000001');
select t.ok('admin reads and writes person_phones',
  (select count(*) from person_phones) = 1
  and (select label from person_phones) = 'mobile'
  and not (select show_in_directory from person_phones)
  and not (select share_with_household from person_phones));
select t.denied(format('insert into person_phones (person_id, number, label) values (%L, ''9000000002'', ''fax'')', :'pv1'),
  '23514', 'label check rejects fax');
select t.ok('admin updates person_phones', t.rows_affected($$update person_phones set show_in_directory = true$$) = 1);
set request.jwt.claim.sub = :R1;
select t.ok('resident reads 0 person_phones', (select count(*) from person_phones) = 0);
select t.denied(format('insert into person_phones (person_id, number) values (%L, ''9000000003'')', :'pv1'), '42501', 'resident cannot write person_phones');
select t.ok('resident cannot update person_phones (0 rows)', t.rows_affected($$update person_phones set number = '1'$$) = 0);
select t.ok('resident cannot delete person_phones (0 rows)', t.rows_affected('delete from person_phones') = 0);
set request.jwt.claim.sub = :A3;
select t.ok('auditor reads 0 person_phones', (select count(*) from person_phones) = 0);
select t.denied(format('insert into person_phones (person_id, number) values (%L, ''9000000004'')', :'pv1'), '42501', 'auditor cannot write person_phones');
set request.jwt.claim.sub = :A1;
select t.ok('admin deletes person_phones', t.rows_affected('delete from person_phones') = 1);

-- anon
reset role;
set role anon;
set request.jwt.claim.sub = '';
select t.denied($$select count(*) from person_identifiers$$, '42501', 'anon cannot read person_identifiers');
select t.denied($$insert into person_identifiers (person_id, voter_id, origin) values (gen_random_uuid(), 'REJ0000005', 'roll_pdf')$$, '42501', 'anon cannot write person_identifiers');
select t.denied($$select count(*) from admin_capabilities$$, '42501', 'anon cannot read admin_capabilities');
select t.denied($$select count(*) from person_phones$$, '42501', 'anon cannot read person_phones');
select t.denied($$select has_capability('voter_ids')$$, '42501', 'anon cannot call has_capability');
select t.denied($$select approve_capability(gen_random_uuid())$$, '42501', 'anon cannot call approve_capability');

reset role;

-- ------------------------------------------------------------------ home page functions
\echo == household_cards / household_detail
-- Synthetic fixtures. V1 lives at HP1 (verified), V2 lives at HP2 (verified); V3 has no household.
\set V1 '''00000000-0000-0000-0000-000000000091'''
\set V2 '''00000000-0000-0000-0000-000000000092'''
\set V3 '''00000000-0000-0000-0000-000000000093'''
insert into auth.users values (:V1), (:V2), (:V3);
insert into houses (house_no, plot_no, main_road, cross_road) values
  ('HP1', 9101, 'Main A', '1st Cross'), ('HP2', 9102, null, null), ('HP3', 9103, 'Main B', null),
  ('HP4', 9104, null, null), ('HP5', 9105, null, null);
insert into people (house_no, user_id, full_name, age, gender, relative_type, relative_name, phone, show_phone, hidden_from_directory, confirmed, seed_id) values
  ('HP1', :V1, 'Head Hana',   50, 'F', 'Husband', 'Rel Hari', '9111111111', true,  false, true,  'HP-1'),
  ('HP1', null, 'Hidden Hari', 70, 'M', 'Father',  'Rel One',  '9666666666', true,  true,  true,  'HP-2'),
  ('HP1', null, 'Unconf Uma',  20, 'F', 'Father',  'Rel Two',  '9222222222', true,  false, false, 'HP-3'),
  ('HP1', null, 'Conf Cora',   30, 'F', 'Father',  'Rel Three','9333333333', false, false, true,  'HP-4'),
  ('HP2', :V2, 'Vee Two',      40, 'F', 'Father',  'Rel Four', null,         false, false, true,  'HP-5'),
  ('HP3', null, 'Hidden Hugo', 55, 'M', 'Father',  'Rel Five', null,         false, true,  true,  'HP-6'),
  ('HP4', null, 'Ghost Gita',  33, 'F', 'Father',  'Rel Six',  null,         false, false, false, 'HP-7');
select id as hp1 from people where seed_id = 'HP-1' \gset
select id as hp3 from people where seed_id = 'HP-3' \gset
select id as hp4 from people where seed_id = 'HP-4' \gset
select id as hp5 from people where seed_id = 'HP-5' \gset
select id as hp6 from people where seed_id = 'HP-6' \gset
insert into household_memberships (house_no, person_id, role, verified_by, verified_at) values
  ('HP1', :'hp1', 'owner', :A1, now()), ('HP2', :'hp5', 'owner', :A1, now());
insert into house_heads (house_no, person_id, source, confirmed) values
  ('HP1', :'hp1', 'committee', true), ('HP2', :'hp5', 'roll_relations', false), ('HP3', :'hp6', 'committee', true);
insert into person_phones (person_id, number, show_in_directory, share_with_household) values
  (:'hp1', '9555555555', true,  false),
  (:'hp4', '9444444444', false, true),
  (:'hp3', '9777777777', false, false);

-- anon
set role anon;
set request.jwt.claim.sub = '';
select t.denied($$select * from household_cards()$$, '42501', 'anon cannot execute household_cards');
select t.denied($$select * from household_detail('HP1')$$, '42501', 'anon cannot execute household_detail');
reset role;

set role authenticated;

-- signed-in outsider (V3: no household, not admin)
set request.jwt.claim.sub = :V3;
select t.ok('outsider gets 0 rows from household_cards', (select count(*) from household_cards()) = 0);
select t.ok('outsider gets 0 rows from household_detail', (select count(*) from household_detail('HP1')) = 0);

-- another resident (V2)
set request.jwt.claim.sub = :V2;
select t.ok('household_cards returns one row per house', (select count(*) from household_cards()) = (select count(*) from houses));
select t.ok('resident sees the confirmed head as head_name',
  (select head_name from household_cards() where house_no = 'HP1') = 'Head Hana');
select t.ok('unconfirmed head row gives null head_name',
  (select head_name from household_cards() where house_no = 'HP2') is null);
select t.ok('hidden head gives null head_name to a resident',
  (select head_name from household_cards() where house_no = 'HP3') is null);
select t.ok('resident names exclude unconfirmed and hidden people',
  (select names from household_cards() where house_no = 'HP1') = array['Conf Cora', 'Head Hana']);
select t.ok('resident phones exclude unconfirmed, hidden, show_phone=false and unshared person_phones',
  (select phones from household_cards() where house_no = 'HP1') = array['9111111111', '9555555555']);
select t.ok('phones is an empty array, never null',
  (select phones from household_cards() where house_no = 'HP5') = '{}'::text[]);
select t.ok('listed is false for a house with only an unconfirmed person (resident)',
  not (select listed from household_cards() where house_no = 'HP4'));
select t.ok('listed is true for a confirmed head, even a hidden one',
  (select listed from household_cards() where house_no = 'HP3'));
select t.ok('roads come through',
  (select main_road || '/' || cross_road from household_cards() where house_no = 'HP1') = 'Main A/1st Cross');
select t.ok('a house with neither road returns both null',
  (select main_road is null and cross_road is null from household_cards() where house_no = 'HP5'));
select t.ok('household_detail as another resident hides age, gender, relatives',
  (select count(*) from household_detail('HP1') where age is not null or gender is not null
     or relative_type is not null or relative_name is not null) = 0);
select t.ok('household_detail as another resident lists only confirmed, not hidden people',
  (select array_agg(full_name order by full_name) from household_detail('HP1')) = array['Conf Cora', 'Head Hana']);
select t.ok('household_detail as another resident: head first, only directory phones',
  (select full_name from household_detail('HP1') limit 1) = 'Head Hana'
  and (select is_head from household_detail('HP1') limit 1)
  and (select phones from household_detail('HP1') where full_name = 'Head Hana') = array['9111111111', '9555555555']
  and (select phones from household_detail('HP1') where full_name = 'Conf Cora') = '{}'::text[]);

-- household member (V1)
set request.jwt.claim.sub = :V1;
select t.ok('household member sees everyone at the door with ages, head first',
  (select array_agg(full_name order by ord) from (select full_name, row_number() over () ord from household_detail('HP1')) x)
    = array['Head Hana', 'Hidden Hari', 'Conf Cora', 'Unconf Uma']
  and (select age from household_detail('HP1') where full_name = 'Hidden Hari') = 70
  and (select relative_name from household_detail('HP1') where full_name = 'Conf Cora') = 'Rel Three');
select t.ok('household member sees household-shared phones but not private ones',
  (select phones from household_detail('HP1') where full_name = 'Conf Cora') = array['9444444444']
  and (select phones from household_detail('HP1') where full_name = 'Unconf Uma') = array['9222222222']);

-- admin (A1)
set request.jwt.claim.sub = :A1;
select t.ok('admin sees the hidden head by name',
  (select head_name from household_cards() where house_no = 'HP3') = 'Hidden Hugo');
select t.ok('admin names include unconfirmed and hidden people',
  (select names from household_cards() where house_no = 'HP1') = array['Conf Cora', 'Head Hana', 'Hidden Hari', 'Unconf Uma']);
select t.ok('admin phones include every number at the door',
  (select phones from household_cards() where house_no = 'HP1')
    = array['9111111111', '9222222222', '9333333333', '9444444444', '9555555555', '9666666666', '9777777777']);
select t.ok('listed is true for an admin when the house has any person',
  (select listed from household_cards() where house_no = 'HP4'));
select t.ok('listed stays false for an empty house even for an admin',
  not (select listed from household_cards() where house_no = 'HP5'));
select t.ok('admin household_detail shows ages and the head first',
  (select full_name from household_detail('HP1') limit 1) = 'Head Hana'
  and (select count(*) from household_detail('HP1')) = 4
  and (select age from household_detail('HP1') where full_name = 'Unconf Uma') = 20);
select t.ok('admin household_detail phones include unshared numbers',
  (select phones from household_detail('HP1') where full_name = 'Unconf Uma') = array['9222222222', '9777777777']);

-- no voter data
select t.ok('function results mention neither voter nor identifier',
  pg_get_function_result('household_cards()'::regprocedure) !~* '(voter|identifier)'
  and pg_get_function_result('household_detail(text)'::regprocedure) !~* '(voter|identifier)');

reset role;
\echo ALL ADMIN-PATH CHECKS PASSED
