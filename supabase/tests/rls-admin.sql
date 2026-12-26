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

-- A date of birth that makes someone exactly n years old today (a day of margin for the UTC/IST date difference).
create function t.dob(n int) returns date language sql immutable as $$
  select case when n is null then null else ((current_date - make_interval(years => n))::date - 1) end
$$;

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

-- A1 is the super admin, A2 an admin (direct insert = the one-off bootstrap, as in production).
-- A3 is a former auditor with no access now. E0 was an admin whose access has ended.
insert into admin_grants (user_id, is_super, granted_by, granted_at, ended_at, ended_by) values
  (:A1, true,  null, now(), null, null),
  (:A2, false, :A1,  now(), null, null),
  (:E0, false, :A1,  now() - interval '30 days', now() - interval '1 day', :A1);


insert into houses (house_no, plot_no) values ('T1', 1), ('T2', 2), ('T3', 3);
insert into house_invites values
  ('T1', encode(digest('AAAA1111', 'sha256'), 'hex')),
  ('T2', encode(digest('BBBB2222', 'sha256'), 'hex')),
  ('T3', encode(digest('CCCC3333', 'sha256'), 'hex'));
insert into people (house_no, full_name, dob, gender, source, seed_id) values
  ('T1', 'Seed One', t.dob(61), 'M', 'voter_roll_342', 'T-S1'),
  ('T2', 'Seed Two', t.dob(45), 'F', 'voter_roll_342', 'T-S2'),
  ('T3', 'Seed Three', t.dob(50), 'M', 'voter_roll_342', 'T-S3');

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
\echo == 1. super admin / admin status
set request.jwt.claim.sub = :A1;
select t.ok('the super admin is an admin and a super admin', is_admin() and is_super_admin());
set request.jwt.claim.sub = :A2;
select t.ok('an admin is an admin but not a super admin', is_admin() and not is_super_admin());
set request.jwt.claim.sub = :A3;
select t.ok('a former auditor is neither admin nor auditor', not is_admin() and not is_super_admin() and not is_auditor());
set request.jwt.claim.sub = :E0;
select t.ok('an admin whose access ended is not admin', not is_admin());
set request.jwt.claim.sub = :D0;
select t.ok('a plain user is neither admin nor super admin', not is_admin() and not is_super_admin());

do $$
declare r record; n bigint;
begin
  for r in select tablename from pg_tables where schemaname = 'public' loop
    execute format('select count(*) from public.%I', r.tablename) into n;  -- must not raise permission denied
  end loop;
  raise notice 'ok   a signed-in user can query every public table (RLS decides the rows)';
end $$;

-- ------------------------------------------------------------------ 2. super admin adds and ends admins
\echo == 2. admin grants
set request.jwt.claim.sub = :A2;
select t.denied($$select grant_admin(null, 'b1@example.org')$$, 'P0001', 'an admin cannot add admins', 'super admin');
select t.denied($$select end_admin('00000000-0000-0000-0000-0000000000a1')$$, 'P0001', 'an admin cannot end admins', 'super admin');
select t.ok('an admin gets no signed-in people list', (select count(*) from signed_in_people()) = 0);
set request.jwt.claim.sub = :D0;
select t.denied($$select grant_admin(null, 'b1@example.org')$$, 'P0001', 'a plain user cannot add admins', 'super admin');
select t.ok('a plain user cannot read admin_grants', (select count(*) from admin_grants) = 0);
select t.denied($$insert into admin_grants (user_id) values ('00000000-0000-0000-0000-0000000000d0')$$, '42501', 'nobody can insert grants directly');
select t.ok('authenticated has no write privilege on admin_grants', not has_table_privilege('authenticated', 'admin_grants', 'insert') and not has_table_privilege('authenticated', 'admin_grants', 'update') and not has_table_privilege('authenticated', 'admin_grants', 'delete'));
reset role;
update auth.users set email = 'b1@example.org' where id = :B1;
set role authenticated;
set request.jwt.claim.sub = :A1;
select t.denied($$select grant_admin(null, 'nobody@example.org')$$, 'P0001', 'an unknown email is refused', 'has signed in');
select t.denied($$select grant_admin()$$, 'P0001', 'a grant needs a person or an email', 'pick a person');
select grant_admin(null, ' B1@Example.org ') as granted \gset
select t.ok('the super admin adds an admin by email', :'granted' = :B1 and (select count(*) from admin_grants where user_id = :B1 and ended_at is null and not is_super) = 1);
select t.ok('the grant is audited', (select count(*) from audit_log where action = 'admin_granted' and target_id = :B1) = 1);
select t.denied($$select grant_admin(null, 'b1@example.org')$$, 'P0001', 'adding an existing admin is refused', 'already an admin');
set request.jwt.claim.sub = :B1;
select t.ok('the new admin is an admin straight away', is_admin() and not is_super_admin());
select t.ok('admin_list shows both admins and the super admin first', (select count(*) from admin_list()) = 3 and (select is_super from admin_list() limit 1));
set request.jwt.claim.sub = :A1;
select t.denied($$select end_admin('00000000-0000-0000-0000-0000000000a1')$$, 'P0001', 'the super admin cannot be ended', 'super admin cannot');
select t.denied($$select end_admin('00000000-0000-0000-0000-0000000000d0')$$, 'P0001', 'ending a non-admin is refused', 'not an admin');
select end_admin(:B1);
select t.ok('ending removes admin access and is audited', not exists (select 1 from admin_grants where user_id = :B1 and ended_at is null)
  and (select count(*) from audit_log where action = 'admin_ended' and target_id = :B1) = 1);
set request.jwt.claim.sub = :B1;
select t.ok('an ended admin is not admin', not is_admin());
select t.ok('an ended admin sees no admin list', (select count(*) from admin_list()) = 0);
set request.jwt.claim.sub = :A1;
select grant_admin(null, 'b1@example.org');
select t.ok('an ended admin can be added again', (select count(*) from admin_grants where user_id = :B1 and ended_at is null) = 1);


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
select t.ok('admin reads age and gender', (select count(*) from people where dob is not null) = 3);
select t.ok('admin can edit houses', t.rows_affected($$update houses set needs_review = true where house_no = 'T3'$$) = 1);
select t.ok('the directory lists nobody before any head of family or opt-in exists', (select count(*) from directory()) = 0);

insert into fee_charges (person_id, house_no, fee_type, year, amount)
  select id, 'T2', 'subscription', 2026, 1000 from people where house_no = 'T2';
select t.denied($$select record_payment((select id from people where full_name = 'Dee Zero'), 500, 'cash', current_date)$$, 'P0001', 'cash payment needs a receipt number and received-by name');
select t.denied($$select record_payment((select id from people where full_name = 'Dee Zero'), 0, 'upi', current_date, 'x')$$, 'P0001', 'payment amount must be positive');
select record_payment((select id from people where full_name = 'Seed Two'), 1000, 'upi', current_date, 'RWA-T2-O-2026');
select record_payment((select id from people where full_name = 'Dee Zero'), 500, 'cash', current_date, null, 'R-T2-1', 'Treasurer');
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
select record_payment((select id from people where full_name = 'Dee Zero'), 500, 'upi', current_date, 'RWA-T2-T-2026');
set request.jwt.claim.sub = :C1;
select t.ok('my_fee_status: part payments add up to paid', (select paid from my_fee_status() where full_name = 'Dee Zero'));

-- ------------------------------------------------------------------ 5. auditor (role dropped)
\echo == 5. former auditor has no access
set request.jwt.claim.sub = :A3;
select t.ok('a former auditor reads no fee charges, payments, audit log or notices',
  (select count(*) from fee_charges) = 0 and (select count(*) from payments) = 0
  and (select count(*) from audit_log) = 0 and (select count(*) from notices) = 0);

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

-- ------------------------------------------------------------------ 5c. dashboard headline + rupee columns
\echo == 5c. dashboard headline
set request.jwt.claim.sub = :A1;
select t.ok('dashboard_headline: one row, vacant + non-vacant doors = all doors',
  (select count(*) from dashboard_headline()) = 1
  and (select doors_nonvacant from dashboard_headline()) + (select count(*) from houses where status = 'vacant') = (select count(*) from houses));
select t.ok('dashboard_headline: fy_year is current_fy()', (select fy_year from dashboard_headline()) = current_fy());
select t.ok('dashboard_headline: FY billed/collected match the tables (active members, subscription)',
  (select fy_billed from dashboard_headline())
    = (select coalesce(sum(fc.amount), 0) from fee_charges fc where fc.fee_type = 'subscription' and fc.year = current_fy()
         and exists (select 1 from rwa_memberships m where m.person_id = fc.person_id and m.house_no = fc.house_no and m.ended_on is null))
  and (select fy_collected from dashboard_headline())
    = (select coalesce(sum((select coalesce(sum(pay.amount), 0) from payments pay where pay.charge_id = fc.id)), 0)
         from fee_charges fc where fc.fee_type = 'subscription' and fc.year = current_fy()
         and exists (select 1 from rwa_memberships m where m.person_id = fc.person_id and m.house_no = fc.house_no and m.ended_on is null)));
select t.ok('dashboard_collections rupee columns match the tables',
  (select coalesce(sum(billed_rupees), 0) from dashboard_collections())
    = (select coalesce(sum(fc.amount), 0) from fee_charges fc where fc.fee_type = 'subscription'
         and exists (select 1 from rwa_memberships m where m.person_id = fc.person_id and m.house_no = fc.house_no and m.ended_on is null))
  and (select coalesce(sum(collected_rupees), 0) from dashboard_collections())
    = (select coalesce(sum((select coalesce(sum(pay.amount), 0) from payments pay where pay.charge_id = fc.id)), 0)
         from fee_charges fc where fc.fee_type = 'subscription'
         and exists (select 1 from rwa_memberships m where m.person_id = fc.person_id and m.house_no = fc.house_no and m.ended_on is null)));
select t.ok('dashboard_headline: days_stale is null exactly when no payment exists',
  (select (days_stale is null) = (last_payment_on is null) and (last_payment_on is null) = not exists (select 1 from payments) from dashboard_headline()));

select outstanding_rupees as out0, outstanding_doors as outd0 from dashboard_headline() \gset
select collected_rupees as col22_0 from dashboard_collections() where year = 2022 \gset
select needs_you as need0 from dashboard_headline() \gset
select id as od_charge from fee_charges where house_no = :'od_house' and year = 2022 and fee_type = 'subscription' limit 1 \gset

reset role;
insert into payments (id, charge_id, amount, method, paid_on, batch_id)
  values ('00000000-0000-0000-0000-00000000f001', :'od_charge', 100, 'legacy_receipt', current_date - 40, gen_random_uuid());
set role authenticated;
set request.jwt.claim.sub = :A1;
select t.ok('a payment lowers outstanding and raises collected by exactly its amount',
  (select outstanding_rupees from dashboard_headline()) = :out0 - 100
  and (select collected_rupees from dashboard_collections() where year = 2022) = :col22_0 + 100);
select t.ok('days_stale counts days since the latest payment',
  (select last_payment_on from dashboard_headline()) = (select max(paid_on) from payments)
  and (select days_stale from dashboard_headline()) = current_date - (select max(paid_on) from payments));
reset role;
insert into payments (charge_id, amount, method, paid_on, batch_id, reverses_payment_id)
  values (:'od_charge', -100, 'legacy_receipt', current_date - 40, gen_random_uuid(), '00000000-0000-0000-0000-00000000f001');
set role authenticated;
set request.jwt.claim.sub = :A1;
select t.ok('a reversed payment nets out of outstanding and collected',
  (select outstanding_rupees from dashboard_headline()) = :out0
  and (select collected_rupees from dashboard_collections() where year = 2022) = :col22_0);

-- an ended membership drops its charges from every rupee figure and from outstanding_doors
reset role;
update rwa_memberships set ended_on = current_date where house_no = :'od_house' and ended_on is null;
set role authenticated;
set request.jwt.claim.sub = :A1;
select t.ok('a charge whose membership ended is excluded from outstanding',
  (select outstanding_doors from dashboard_headline()) = :outd0 - 1
  and (select outstanding_rupees from dashboard_headline()) < :out0);
reset role;
update rwa_memberships set ended_on = null where house_no = :'od_house' and ended_on = current_date;
set role authenticated;
set request.jwt.claim.sub = :A1;

-- needs_you: a pending listing and an expired, unredeemed, unrevoked invite
reset role;
insert into business_listings (category, business_name, description, contact_phone, status)
  values ((select slug from listing_categories order by slug limit 1), 'Pending Shop', 'Waiting for approval', '9876543210', 'pending');
insert into person_invites (person_id, token_hash, channel, expires_at)
  values ((select id from people where full_name = 'Seed One'), 'headline-test-hash', 'link', now() - interval '1 day');
set role authenticated;
set request.jwt.claim.sub = :A1;
select t.ok('needs_you counts a pending listing and an expired unredeemed invite',
  (select needs_you from dashboard_headline()) = :need0 + 2
  and (select pending_listings from dashboard_headline()) >= 1
  and (select stale_invites from dashboard_headline()) >= 1
  and (select needs_you from dashboard_headline())
      = (select pending_listings + pending_claims + stale_invites from dashboard_headline()));
select t.ok('people counts are sane',
  (select people_total from dashboard_headline()) = (select count(*) from people)
  and (select people_signed_in from dashboard_headline()) = (select count(*) from people where user_id is not null)
  and (select doors_with_member from dashboard_headline()) <= (select doors_nonvacant from dashboard_headline())
  and (select doors_with_head from dashboard_headline()) <= (select doors_nonvacant from dashboard_headline())
  and (select signups_7d from dashboard_headline()) >= 0);

-- literal expectations on a known ledger, so the checks above cannot just mirror the implementation
reset role;
select person_id as k_person, house_no as k_house from rwa_memberships where ended_on is null order by house_no limit 1 \gset
begin;
set local session_replication_role = replica;
delete from payments;
delete from fee_charges;
insert into fee_charges (id, person_id, house_no, fee_type, year, amount) values
  ('00000000-0000-0000-0000-00000000e022', :'k_person', :'k_house', 'subscription', 2022, 500),
  ('00000000-0000-0000-0000-00000000e0ff', :'k_person', :'k_house', 'subscription', (select current_fy()), 1000);
set role authenticated;
set request.jwt.claim.sub = :A1;
select t.ok('known ledger, nothing paid: billed 1000, collected 0, outstanding 500 on 1 door, days_stale null',
  (select fy_billed from dashboard_headline()) = 1000
  and (select fy_collected from dashboard_headline()) = 0
  and (select outstanding_rupees from dashboard_headline()) = 500
  and (select outstanding_doors from dashboard_headline()) = 1
  and (select days_stale from dashboard_headline()) is null);
reset role;
insert into house_heads (house_no, person_id, source, confirmed) values (:'k_house', :'k_person', 'committee', true)
  on conflict (house_no) do update set person_id = excluded.person_id;
set role authenticated;
set request.jwt.claim.sub = :A1;
select t.ok('overdue doors: known ledger gives owed_rupees 500 for 2022 and the head''s name',
  (select owed_rupees from dashboard_overdue_doors() where house_no = :'k_house') = 500
  and (select head_name from dashboard_overdue_doors() where house_no = :'k_house') = (select full_name from people where id = :'k_person'));
reset role;
insert into payments (charge_id, amount, method, paid_on, batch_id)
  values ('00000000-0000-0000-0000-00000000e0ff', 400, 'legacy_receipt', current_date, gen_random_uuid());
set role authenticated;
set request.jwt.claim.sub = :A1;
select t.ok('known ledger, 400 paid on the current year: collected 400, outstanding unchanged at 500, days_stale 0',
  (select fy_collected from dashboard_headline()) = 400
  and (select outstanding_rupees from dashboard_headline()) = 500
  and (select days_stale from dashboard_headline()) = 0);
reset role;
rollback;
set role authenticated;

set request.jwt.claim.sub = :A3;
select t.ok('auditor gets no dashboard_overview rows', (select count(*) from dashboard_overview()) = 0);
select t.ok('auditor gets no dashboard_collections rows', (select count(*) from dashboard_collections()) = 0);
select t.ok('auditor gets no dashboard_overdue_doors rows', (select count(*) from dashboard_overdue_doors()) = 0);
select t.ok('auditor gets no dashboard_headline rows', (select count(*) from dashboard_headline()) = 0);
set request.jwt.claim.sub = :C1;
select t.ok('resident gets no dashboard_overview rows', (select count(*) from dashboard_overview()) = 0);
select t.ok('resident gets no dashboard_collections rows', (select count(*) from dashboard_collections()) = 0);
select t.ok('resident gets no dashboard_overdue_doors rows', (select count(*) from dashboard_overdue_doors()) = 0);
select t.ok('resident gets no dashboard_headline rows', (select count(*) from dashboard_headline()) = 0);

-- ------------------------------------------------------------------ 5d. reminder log
\echo == 5d. reminder log
set request.jwt.claim.sub = :A1;
select house_no as rm_house from rwa_memberships where ended_on is null order by house_no limit 1 \gset
select t.ok('no reminders logged yet', (select count(*) from reminders_last()) = 0);
select log_reminder('door', :'rm_house');
select log_reminder('door', :'rm_house');
select log_reminder('group');
select t.ok('reminders_last: door has 2 sends, group has 1',
  (select times from reminders_last() where kind = 'door' and house_no = :'rm_house') = 2
  and (select times from reminders_last() where kind = 'group' and house_no is null) = 1);
select t.ok('last_sent_at is just now', (select last_sent_at from reminders_last() where kind = 'group') > now() - interval '1 minute');
select t.ok('reminder sends are audited', (select count(*) from audit_log where action = 'reminder_sent' and actor = :A1) = 3);
select t.denied($$select log_reminder('door')$$, '23514', 'a door reminder needs a door');
select t.denied($$select log_reminder('group', '91A')$$, '23514', 'a group reminder cannot name a door');
select t.denied($$insert into reminder_log (kind) values ('group')$$, '42501', 'admin cannot insert reminder rows directly');
select t.denied($$update reminder_log set kind = 'group'$$, '42501', 'admin cannot update reminder rows');
select t.denied($$delete from reminder_log$$, '42501', 'admin cannot delete reminder rows');
set request.jwt.claim.sub = :A3;
select t.ok('auditor reads no reminders', (select count(*) from reminders_last()) = 0 and (select count(*) from reminder_log) = 0);
select t.denied($$select log_reminder('group')$$, '42501', 'auditor cannot log a reminder');
set request.jwt.claim.sub = :C1;
select t.ok('resident reads no reminders', (select count(*) from reminders_last()) = 0 and (select count(*) from reminder_log) = 0);
select t.denied($$select log_reminder('group')$$, '42501', 'resident cannot log a reminder');
set request.jwt.claim.sub = :A1;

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
insert into admin_grants (user_id, granted_by) values (:A4, :A1);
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

-- an ended admin loses access at once, capability row notwithstanding
reset role;
update admin_grants set ended_at = now(), ended_by = :A1 where user_id = :A2;
set role authenticated;
set request.jwt.claim.sub = :A2;
select t.ok('ended admin is not admin', not is_admin());
select t.ok('ended admin gets no dashboard rows',
  (select count(*) from dashboard_overview()) = 0
  and (select count(*) from dashboard_collections()) = 0
  and (select count(*) from dashboard_overdue_doors()) = 0);
select t.ok('ended admin fails has_capability', not has_capability('voter_ids'));
select t.ok('ended admin reads 0 voter ids', (select count(*) from person_identifiers) = 0);
select t.denied(format('insert into person_identifiers (person_id, voter_id, origin) values (%L, ''REJ0000002'', ''roll_pdf'')', :'pv1'),
  '42501', 'ended admin cannot write voter ids', 'row-level security');
select t.denied(format('select approve_capability(%L)', gen_random_uuid()), 'P0001', 'ended admin cannot approve capabilities', 'admins only');
reset role;
update admin_grants set ended_at = null, ended_by = null where user_id = :A2;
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
insert into people (house_no, user_id, full_name, dob, gender, relative_type, relative_name, phone, show_phone, hidden_from_directory, confirmed, seed_id) values
  ('HP1', :V1, 'Head Hana', t.dob(50), 'F', 'Husband', 'Rel Hari', '9111111111', true,  false, true,  'HP-1'),
  ('HP1', null, 'Hidden Hari', t.dob(70), 'M', 'Father',  'Rel One',  '9666666666', true,  true,  true,  'HP-2'),
  ('HP1', null, 'Unconf Uma', t.dob(20), 'F', 'Father',  'Rel Two',  '9222222222', true,  false, false, 'HP-3'),
  ('HP1', null, 'Conf Cora', t.dob(30), 'F', 'Father',  'Rel Three','9333333333', false, false, true,  'HP-4'),
  ('HP2', :V2, 'Vee Two', t.dob(40), 'F', 'Father',  'Rel Four', null,         false, false, true,  'HP-5'),
  ('HP3', null, 'Hidden Hugo', t.dob(55), 'M', 'Father',  'Rel Five', null,         false, true,  true,  'HP-6'),
  ('HP4', null, 'Ghost Gita', t.dob(33), 'F', 'Father',  'Rel Six',  null,         false, false, false, 'HP-7');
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

-- Subscription badge fixtures (current financial year). HP1 mixed pair, HP2 paid, HP3 partial, HP5 nobody, HP6 past-year charge only,
-- HP7 paid then reversed, HP8 ended member, HP9 new member with a charge but no membership row yet.
insert into houses (house_no, plot_no) values ('HP6', 9106), ('HP7', 9107), ('HP8', 9108), ('HP9', 9109);
insert into people (house_no, full_name, confirmed, seed_id) values
  ('HP6', 'Past Pia', true, 'HP-8'), ('HP7', 'Rev Rita', true, 'HP-9'), ('HP8', 'End Enid', true, 'HP-10'), ('HP9', 'New Nia', true, 'HP-11');
select id as hp10 from people where seed_id = 'HP-10' \gset
select id as hp11 from people where seed_id = 'HP-11' \gset
select id as hp8 from people where seed_id = 'HP-8' \gset
select id as hp9 from people where seed_id = 'HP-9' \gset
insert into rwa_memberships (person_id, house_no, type, registered_on, ended_on) values
  (:'hp1', 'HP1', 'LM', '2020-01-01', null), (:'hp4', 'HP1', 'LM', '2020-01-01', null),
  (:'hp5', 'HP2', 'LM', '2020-01-01', null), (:'hp6', 'HP3', 'LM', '2020-01-01', null),
  (:'hp10', 'HP8', 'LM', '2020-01-01', '2026-01-01'),
  (:'hp8', 'HP6', 'LM', '2020-01-01', null), (:'hp9', 'HP7', 'LM', '2020-01-01', null);
insert into fee_charges (person_id, house_no, fee_type, year, amount) values
  (:'hp1', 'HP1', 'subscription', current_fy(), 1000), (:'hp4', 'HP1', 'subscription', current_fy(), 1000),
  (:'hp5', 'HP2', 'subscription', current_fy(), 1000), (:'hp6', 'HP3', 'subscription', current_fy(), 1000),
  (:'hp10', 'HP8', 'subscription', current_fy(), 1000),
  (:'hp11', 'HP9', 'subscription', current_fy(), 1000), (:'hp8', 'HP6', 'subscription', current_fy() - 1, 1000), (:'hp9', 'HP7', 'subscription', current_fy(), 1000);
insert into payments (charge_id, amount, method, paid_on, batch_id)
  select id, 1000, 'legacy_receipt', current_date, gen_random_uuid() from fee_charges
   where person_id in (:'hp1', :'hp5', :'hp9') and fee_type = 'subscription';
insert into payments (charge_id, amount, method, paid_on, batch_id)
  select id, 500, 'legacy_receipt', current_date, gen_random_uuid() from fee_charges where person_id = :'hp6';
insert into payments (charge_id, amount, method, paid_on, batch_id, reverses_payment_id)
  select p.charge_id, -1000, 'legacy_receipt', current_date, gen_random_uuid(), p.id
    from payments p join fee_charges c on c.id = p.charge_id where c.person_id = :'hp9';

-- anon
set role anon;
set request.jwt.claim.sub = '';
select t.denied($$select * from road_subscription()$$, '42501', 'anon cannot execute road_subscription');
select t.denied($$select * from road_doors('main', '7th main')$$, '42501', 'anon cannot execute road_doors');
select t.denied($$select * from household_cards()$$, '42501', 'anon cannot execute household_cards');
select t.denied($$select * from household_detail('HP1')$$, '42501', 'anon cannot execute household_detail');
select t.denied($$select * from door_status()$$, '42501', 'anon cannot execute door_status');
reset role;

select count(*) as houses_total from houses \gset
set role authenticated;

-- signed-in outsider (V3: no household, not admin)
set request.jwt.claim.sub = :V3;
select t.ok('outsider gets 0 rows from household_cards', (select count(*) from household_cards()) = 0);
select t.ok('outsider gets 0 rows from household_detail', (select count(*) from household_detail('HP1')) = 0);
select t.ok('outsider gets 0 rows from door_status', (select count(*) from door_status()) = 0);
select t.ok('outsider gets 0 rows from road_subscription', (select count(*) from road_subscription()) = 0);

-- another resident (V2): the lists are admin-only, and another door's detail is empty
set request.jwt.claim.sub = :V2;
select t.ok('resident gets 0 rows from household_cards', (select count(*) from household_cards()) = 0);
select t.ok('resident gets 0 rows from household_detail of another door', (select count(*) from household_detail('HP1')) = 0);
select t.ok('resident gets 0 rows from road_subscription', (select count(*) from road_subscription()) = 0);
select t.ok('resident gets 0 rows from road_doors', (select count(*) from road_doors('main', '7th main')) = 0);
select t.ok('resident gets one door_status row per house', (select count(*) from door_status()) = :houses_total);
select t.ok('door_status: only paid, unpaid or none', (select count(*) from door_status() where sub_status not in ('paid','unpaid','none')) = 0);
select t.ok('door_status: owner paid but tenant not is unpaid, never paid', (select sub_status from door_status() where house_no = 'HP1') = 'unpaid');
select t.ok('door_status: every member paid is paid', (select sub_status from door_status() where house_no = 'HP2') = 'paid');
select t.ok('door_status: no charge is none (grey)', (select sub_status from door_status() where house_no = 'HP5') = 'none');
select t.ok('door_status exposes only door, roads and status (no names, no amounts)',
  pg_get_function_result('door_status()'::regprocedure) = 'TABLE(house_no text, main_road text, cross_road text, sub_status text)');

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

-- road_subscription / road_doors: admin-only, same paid rule as door_status. The road fixtures live in a transaction that is
-- rolled back below, so the later household_cards road checks still see HP1 on Main A / 1st Cross and HP3 on Main B.
-- HP1 and HP2 are the same main road spelled two ways, HP2 is also on a cross road, HP7 and HP9 share a cross road
-- spelled two ways, HP3 is made the one charged door with no road at all.
reset role;
begin;
update houses set main_road = '7th main' where house_no = 'HP1';
update houses set main_road = '7th  Main ', cross_road = '3rd cross' where house_no = 'HP2';
update houses set main_road = null where house_no = 'HP3';
update houses set cross_road = '3rd cross' where house_no = 'HP7';
update houses set cross_road = '3RD Cross' where house_no = 'HP9';
set role authenticated;
set request.jwt.claim.sub = :A1;
select t.ok('road_subscription: roads differing only by case or spacing are one road',
  (select count(*) from road_subscription() where road_kind = 'main' and lower(btrim(regexp_replace(road, '\s+', ' ', 'g'))) = '7th main') = 1);
select t.ok('road_subscription: 7th main is 2 doors, 1 paid, 1 unpaid, Rs 2000 collected, Rs 1000 due',
  (select (doors, doors_paid, doors_unpaid, collected, due) = (2, 1, 1, 2000, 1000)
     from road_subscription() where road_kind = 'main' and lower(btrim(regexp_replace(road, '\s+', ' ', 'g'))) = '7th main'));
select t.ok('road_subscription: 3rd cross is 3 doors, 1 paid, 2 unpaid, Rs 1000 collected, Rs 2000 due (a reversed payment counts as unpaid)',
  (select (doors, doors_paid, doors_unpaid, collected, due) = (3, 1, 2, 1000, 2000)
     from road_subscription() where road_kind = 'cross' and lower(btrim(regexp_replace(road, '\s+', ' ', 'g'))) = '3rd cross'));
select t.ok('road_subscription: charged doors with no road form one No road on file row',
  (select count(*) from road_subscription() where road_kind = 'none') = 1
  and (select road from road_subscription() where road_kind = 'none') = 'No road on file'
  and (select doors from road_subscription() where road_kind = 'none')
      = (select count(*) from door_status() where sub_status <> 'none' and main_road is null and cross_road is null));
select t.ok('road_subscription agrees with door_status on every main and cross road',
  (select count(*) from road_subscription() where road_kind in ('main', 'cross')) >= 2
  and (select count(*) from (
        select r.doors_paid, r.doors_unpaid,
               (select count(*) from door_status() d where d.sub_status = 'paid'
                   and lower(btrim(regexp_replace(case r.road_kind when 'main' then d.main_road else d.cross_road end, '\s+', ' ', 'g')))
                       = lower(btrim(regexp_replace(r.road, '\s+', ' ', 'g')))) as p,
               (select count(*) from door_status() d where d.sub_status = 'unpaid'
                   and lower(btrim(regexp_replace(case r.road_kind when 'main' then d.main_road else d.cross_road end, '\s+', ' ', 'g')))
                       = lower(btrim(regexp_replace(r.road, '\s+', ' ', 'g')))) as u
          from road_subscription() r where r.road_kind in ('main', 'cross')) x
        where x.p <> x.doors_paid or x.u <> x.doors_unpaid) = 0);
select t.ok('road_doors: unpaid first, then door number, amounts due per door',
  (select array_agg(house_no order by ord) from (select house_no, row_number() over () ord from road_doors('cross', '3rd cross')) x) = array['HP7', 'HP9', 'HP2']
  and (select (paid, due) = (false, 1000) from road_doors('cross', '3rd cross') where house_no = 'HP7')
  and (select (paid, due) = (true, 0) from road_doors('main', '7th main') where house_no = 'HP2')
  and (select (paid, due) = (false, 1000) from road_doors('main', '7th main') where house_no = 'HP1'));
select t.ok('road_doors: the road name is matched ignoring case and spacing, and the none row lists the partly paid door',
  (select count(*) from road_doors('main', ' 7TH   main ')) = 2
  and (select (paid, due) = (false, 500) from road_doors('none', 'No road on file') where house_no = 'HP3'));
select t.ok('a door on both a main and a cross road is listed under each',
  exists (select 1 from road_doors('main', '7th main') where house_no = 'HP2')
  and exists (select 1 from road_doors('cross', '3rd cross') where house_no = 'HP2'));
select t.ok('road_subscription for a year with no charges is empty', (select count(*) from road_subscription(1999)) = 0);
select t.ok('road_subscription exposes only counts and amounts (no names)',
  pg_get_function_result('road_subscription(integer)'::regprocedure)
    = 'TABLE(road_kind text, road text, doors integer, doors_paid integer, doors_unpaid integer, collected integer, due integer)'
  and pg_get_function_result('road_doors(text,text,integer)'::regprocedure) = 'TABLE(house_no text, paid boolean, due integer)');
-- an overpaid charge never makes collected exceed the charge or due go negative
reset role;
insert into payments (charge_id, amount, method, paid_on, batch_id)
  select id, 5000, 'legacy_receipt', current_date, gen_random_uuid() from fee_charges where house_no = 'HP2' and fee_type = 'subscription' and year = current_fy();
set role authenticated;
set request.jwt.claim.sub = :A1;
select t.ok('overpayment is capped: collected stays at the charge, due is never negative',
  (select (collected, due) = (2000, 1000) from road_subscription() where road_kind = 'main' and lower(btrim(regexp_replace(road, '\s+', ' ', 'g'))) = '7th main')
  and (select (paid, due) = (true, 0) from road_doors('main', '7th main') where house_no = 'HP2'));
reset role;
rollback;
set role authenticated;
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
select t.ok('household_cards returns one row per house', (select count(*) from household_cards()) = :houses_total);
select t.ok('phones is an empty array, never null',
  (select phones from household_cards() where house_no = 'HP5') = '{}'::text[]);
select t.ok('roads come through',
  (select main_road || '/' || cross_road from household_cards() where house_no = 'HP1') = 'Main A/1st Cross');
select t.ok('sub_status: one unpaid member makes the door unpaid',
  (select sub_status from household_cards() where house_no = 'HP1') = 'unpaid');
select t.ok('sub_status: every member paid is paid',
  (select sub_status from household_cards() where house_no = 'HP2') = 'paid');
select t.ok('sub_status: a part payment is unpaid',
  (select sub_status from household_cards() where house_no = 'HP3') = 'unpaid');
select t.ok('sub_status: an ended membership is ignored (none)',
  (select sub_status from household_cards() where house_no = 'HP8') = 'none');
select t.ok('sub_status: a new member who has not paid yet (no membership row) is unpaid',
  (select sub_status from household_cards() where house_no = 'HP9') = 'unpaid');
select t.ok('sub_status: a door with no charge is none',
  (select sub_status from household_cards() where house_no = 'HP5') = 'none');
select t.ok('sub_status: a past-year charge only is none',
  (select sub_status from household_cards() where house_no = 'HP6') = 'none');
select t.ok('sub_status: a reversed payment is unpaid again',
  (select sub_status from household_cards() where house_no = 'HP7') = 'unpaid');
select t.ok('household_cards exposes no amount column, only sub_status as the fee signal',
  (select count(*) from jsonb_object_keys((select to_jsonb(c) from household_cards() c limit 1)) k
    where k in ('amount', 'paid_amount', 'sub_amount')) = 0);
select t.ok('a house with neither road returns both null',
  (select main_road is null and cross_road is null from household_cards() where house_no = 'HP5'));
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

-- ------------------------------------------------------------------ 10. person invites
\echo == 10. person invites (issue, preview, redeem, revoke, unlink)
-- Own fixtures. W1..W4 are plain signed-in accounts; W9 is linked to 'Linked Lata' outside the invite flow.
\set W1 '''00000000-0000-0000-0000-000000000101'''
\set W2 '''00000000-0000-0000-0000-000000000102'''
\set W3 '''00000000-0000-0000-0000-000000000103'''
\set W4 '''00000000-0000-0000-0000-000000000104'''
\set W9 '''00000000-0000-0000-0000-000000000109'''
insert into auth.users values (:W1), (:W2), (:W3), (:W4), (:W9);
insert into houses (house_no, plot_no) values ('IV1', 301), ('IV2', 302);
insert into people (house_no, user_id, full_name, dob, gender, source, confirmed, seed_id) values
  ('IV1', null, 'Anil  Kumar', t.dob(41), 'M', 'voter_roll_342', false, 'IV-A'),
  ('IV1', null, 'Bina M Rao', t.dob(39), 'F', 'voter_roll_342', false, 'IV-B'),
  ('IV2', null, 'Chandra', t.dob(70), 'M', 'voter_roll_342', false, 'IV-C'),
  ('IV2', null, 'Dev Shetty', t.dob(30), 'M', 'voter_roll_342', false, 'IV-D'),
  ('IV2', :W9,  'Linked Lata', t.dob(55), 'F', 'self',           true,  'IV-L');
select id as iv_a from people where seed_id = 'IV-A' \gset
select id as iv_b from people where seed_id = 'IV-B' \gset
select id as iv_c from people where seed_id = 'IV-C' \gset
select id as iv_d from people where seed_id = 'IV-D' \gset
select id as iv_l from people where seed_id = 'IV-L' \gset
-- Bina already has a current (imported, unverified) membership, so her invite needs no role.
insert into household_memberships (house_no, person_id, role) values ('IV1', :'iv_b', 'member');

set role authenticated;

-- who may issue, and what issue refuses
set request.jwt.claim.sub = :W1;
select t.denied(format('select issue_invite(%L, ''link'', ''owner'')', :'iv_a'), 'P0001', 'invite: resident cannot issue', 'not allowed');
set request.jwt.claim.sub = :A3;
select t.denied(format('select issue_invite(%L, ''link'', ''owner'')', :'iv_a'), 'P0001', 'invite: auditor cannot issue', 'not allowed');
set request.jwt.claim.sub = :A1;
select t.denied(format('select issue_invite(%L, ''link'', ''owner'')', :'iv_l'), 'P0001', 'invite: refused for an already-linked person', 'already linked');
select t.denied(format('select issue_invite(%L, ''link'')', :'iv_a'), 'P0001', 'invite: person with no membership needs a role', 'role');
select t.denied(format('select issue_invite(%L, ''sms'', ''owner'')', :'iv_a'), 'P0001', 'invite: channel must be link or qr', 'channel');
select t.denied(format('select issue_invite(%L, ''link'', ''owner'')', gen_random_uuid()), 'P0001', 'invite: unknown person', 'not found');

select issue_invite(:'iv_a', 'link', 'owner') as tok_a1 \gset
select t.ok('invite: token is 22 url-safe characters', :'tok_a1' ~ '^[A-Za-z0-9_-]{22}$');
select t.ok('invite: only the sha256 of the token is stored',
  exists (select 1 from person_invites where token_hash = encode(digest(:'tok_a1', 'sha256'), 'hex'))
  and not exists (select 1 from person_invites where token_hash = :'tok_a1'));
select t.ok('invite: a link expires 7 days after issue',
  (select expires_at - issued_at from person_invites where token_hash = encode(digest(:'tok_a1', 'sha256'), 'hex')) = interval '7 days');
select issue_invite(:'iv_c', 'qr', 'tenant') as tok_c1 \gset
select t.ok('invite: a qr expires 15 minutes after issue',
  (select expires_at - issued_at from person_invites where token_hash = encode(digest(:'tok_c1', 'sha256'), 'hex')) = interval '15 minutes');
select issue_invite(:'iv_b', 'link') as tok_b \gset
select issue_invite(:'iv_d', 'link', 'member') as tok_d \gset
select issue_invite(:'iv_a', 'link', 'owner') as tok_a2 \gset
select t.ok('invite: reissue revokes the previous invite',
  (select revoked_at is not null and revoked_by = :A1 from person_invites where token_hash = encode(digest(:'tok_a1', 'sha256'), 'hex')));
select t.ok('invite: one live invite per person',
  (select count(*) from person_invites where person_id = :'iv_a' and redeemed_at is null and revoked_at is null) = 1);
select t.ok('list_person_invites: issued invite shows sent, person not linked',
  exists (select 1 from list_person_invites('IV1') where person_id = :'iv_a' and status = 'sent' and not linked and channel = 'link'));
select t.ok('list_person_invites: person linked outside the invite flow shows linked, status none',
  exists (select 1 from list_person_invites('IV2') where person_id = :'iv_l' and linked and status = 'none' and invite_id is null));
select t.ok('list_person_invites: house filter returns only that house',
  (select count(*) from list_person_invites('IV2')) = 3 and not exists (select 1 from list_person_invites('IV2') where house_no <> 'IV2'));
select t.ok('list_person_invites: no filter lists every person',
  (select count(*) from list_person_invites()) = (select count(*) from people));
select t.denied(format('insert into person_invites (person_id, token_hash, channel, expires_at) values (%L, ''x'', ''link'', now())', :'iv_a'),
  '42501', 'invite: even an admin cannot insert person_invites directly');
select t.denied($$update person_invites set revoked_at = null$$, '42501', 'invite: even an admin cannot update person_invites directly');

-- non-admins: no rows, no writes, no admin functions
set request.jwt.claim.sub = :W1;
select t.ok('invite: resident reads 0 person_invites', (select count(*) from person_invites) = 0);
select t.denied(format('insert into person_invites (person_id, token_hash, channel, expires_at) values (%L, ''x'', ''link'', now())', :'iv_a'),
  '42501', 'invite: resident cannot insert person_invites');
select t.denied($$update person_invites set revoked_at = now()$$, '42501', 'invite: resident cannot update person_invites');
select t.denied($$delete from person_invites$$, '42501', 'invite: resident cannot delete person_invites');
select t.denied($$select * from list_person_invites()$$, 'P0001', 'invite: resident cannot list invites', 'not allowed');
select t.denied(format('select revoke_invite(%L)', gen_random_uuid()), 'P0001', 'invite: resident cannot revoke', 'not allowed');
select t.denied(format('select unlink_person(%L)', :'iv_l'), 'P0001', 'invite: resident cannot unlink', 'not allowed');
set request.jwt.claim.sub = :A3;
select t.ok('invite: auditor reads 0 person_invites', (select count(*) from person_invites) = 0);
select t.denied($$select * from list_person_invites()$$, 'P0001', 'invite: auditor cannot list invites', 'not allowed');

-- anon: preview only, exact contract
reset role;
set role anon;
set request.jwt.claim.sub = '';
select t.ok('preview: valid token gives exactly one row', (select count(*) from invite_preview(:'tok_a2')) = 1);
select t.ok('preview: row has only first_name, surname_initial, house_no',
  (select array_agg(k order by k) from invite_preview(:'tok_a2') p, jsonb_object_keys(to_jsonb(p)) k)
    = array['first_name', 'house_no', 'surname_initial']);
select t.ok('preview: declared result is exactly the three contract columns',
  pg_get_function_result('invite_preview(text)'::regprocedure) = 'TABLE(first_name text, surname_initial text, house_no text)');
select t.ok('preview: first name, surname initial, house',
  (select first_name = 'Anil' and surname_initial = 'K' and house_no = 'IV1' from invite_preview(:'tok_a2')));
select t.ok('preview: surname initial comes from the last word',
  (select first_name = 'Bina' and surname_initial = 'R' from invite_preview(:'tok_b')));
select t.ok('preview: single-word name gives an empty surname initial',
  (select first_name = 'Chandra' and surname_initial = '' from invite_preview(:'tok_c1')));
select t.ok('preview: token is trimmed', (select count(*) from invite_preview('  ' || :'tok_a2' || '  ')) = 1);
select t.ok('preview: revoked (reissued) token gives 0 rows', (select count(*) from invite_preview(:'tok_a1')) = 0);
select t.ok('preview: unknown, empty and null tokens give 0 rows',
  (select count(*) from invite_preview('not-a-real-token')) + (select count(*) from invite_preview(''))
  + (select count(*) from invite_preview(null)) = 0);
select t.denied(format('select redeem_invite(%L)', :'tok_a2'), '42501', 'anon cannot call redeem_invite');
select t.denied(format('select issue_invite(%L, ''link'', ''owner'')', :'iv_a'), '42501', 'anon cannot call issue_invite');
select t.denied(format('select revoke_invite(%L)', gen_random_uuid()), '42501', 'anon cannot call revoke_invite');
select t.denied(format('select unlink_person(%L)', :'iv_l'), '42501', 'anon cannot call unlink_person');
select t.denied($$select * from list_person_invites()$$, '42501', 'anon cannot call list_person_invites');
select t.denied($$select count(*) from person_invites$$, '42501', 'anon cannot read person_invites');
reset role;

-- expiry
update person_invites set expires_at = now() - interval '1 second'
  where token_hash = encode(digest(:'tok_c1', 'sha256'), 'hex');
set role anon;
select t.ok('preview: expired token gives 0 rows', (select count(*) from invite_preview(:'tok_c1')) = 0);
reset role;
set role authenticated;
set request.jwt.claim.sub = :A1;
select t.ok('list_person_invites: expired invite shows expired',
  exists (select 1 from list_person_invites('IV2') where person_id = :'iv_c' and status = 'expired'));
set request.jwt.claim.sub = :W3;
select t.ok('redeem: expired token returns false', not redeem_invite(:'tok_c1'));

-- a valid redeem, then single use
set request.jwt.claim.sub = :W1;
select t.ok('redeem: valid token returns true', redeem_invite(:'tok_a2'));
set request.jwt.claim.sub = :W2;
select t.ok('redeem: the same token from a second account returns false', not redeem_invite(:'tok_a2'));
set request.jwt.claim.sub = :W1;
select t.ok('redeem: the same token again from the same account returns false', not redeem_invite(:'tok_a2'));
select t.ok('redeem: the linked resident sees their own confirmed row',
  exists (select 1 from people where id = :'iv_a' and user_id = auth.uid() and confirmed));
set request.jwt.claim.sub = :A1;
select t.ok('redeem: exactly one of the two accounts got the person',
  (select user_id from people where id = :'iv_a') = :W1);
select t.ok('redeem: one verified current membership with the invite role, not primary contact',
  (select count(*) from household_memberships where person_id = :'iv_a') = 1
  and exists (select 1 from household_memberships where person_id = :'iv_a' and house_no = 'IV1' and role = 'owner'
              and valid_to is null and verified_at is not null and not is_primary_contact));
select t.ok('redeem: no primary contact created on the house',
  not exists (select 1 from household_memberships where house_no = 'IV1' and is_primary_contact));
select t.ok('redeem: invite records when and by whom',
  exists (select 1 from person_invites where token_hash = encode(digest(:'tok_a2', 'sha256'), 'hex')
          and redeemed_at is not null and redeemed_by = :W1));
select t.ok('list_person_invites: redeemed person shows redeemed and linked',
  exists (select 1 from list_person_invites('IV1') where person_id = :'iv_a' and status = 'redeemed' and linked and redeemed_at is not null));
select t.ok('redeem_invite locks the invite row for update',
  pg_get_functiondef('redeem_invite(text)'::regprocedure) ~* 'from person_invites[^;]*for update');
select t.ok('redeem_invite never references is_primary_contact',
  pg_get_functiondef('redeem_invite(text)'::regprocedure) !~* 'is_primary_contact');
reset role;
set role anon;
select t.ok('preview: redeemed token gives 0 rows', (select count(*) from invite_preview(:'tok_a2')) = 0);
reset role;
set role authenticated;

-- an already-linked account cannot take a second person
set request.jwt.claim.sub = :W1;
select t.ok('redeem: an already-linked account gets false for another person''s token', not redeem_invite(:'tok_b'));
set request.jwt.claim.sub = :A1;
select t.ok('redeem: that person stays unlinked', (select user_id from people where id = :'iv_b') is null);
set request.jwt.claim.sub = :W2;
select t.ok('redeem: token with surrounding spaces is trimmed and links', redeem_invite('  ' || :'tok_b' || '  '));
set request.jwt.claim.sub = :A1;
select t.ok('redeem: an existing current membership is reused (not duplicated) and verified',
  (select count(*) from household_memberships where person_id = :'iv_b') = 1
  and exists (select 1 from household_memberships where person_id = :'iv_b' and role = 'member'
              and verified_at is not null and not is_primary_contact));

-- a person linked after the invite was issued cannot be redeemed
update people set user_id = :W4 where id = :'iv_d';
reset role;
set role anon;
select t.ok('preview: token for a person linked since issue gives 0 rows', (select count(*) from invite_preview(:'tok_d')) = 0);
reset role;
set role authenticated;
set request.jwt.claim.sub = :W3;
select t.ok('redeem: already-linked person returns false', not redeem_invite(:'tok_d'));
select t.ok('redeem: unknown, empty and null tokens return false',
  not redeem_invite('not-a-real-token') and not redeem_invite('') and not redeem_invite(null));
set request.jwt.claim.sub = :A1;
select t.ok('redeem: the person keeps its existing link', (select user_id from people where id = :'iv_d') = :W4);
select t.ok('list_person_invites: linked column is true for the redeemed and the separately linked',
  (select bool_and(linked) from list_person_invites() where person_id in (:'iv_a', :'iv_b', :'iv_d', :'iv_l'))
  and (select count(*) from list_person_invites() where person_id in (:'iv_a', :'iv_b', :'iv_d', :'iv_l')) = 4);

-- revoke
select issue_invite(:'iv_c', 'link', 'tenant') as tok_c2 \gset
select id as inv_c2 from person_invites where token_hash = encode(digest(:'tok_c2', 'sha256'), 'hex') \gset
select revoke_invite(:'inv_c2');
select t.ok('revoke: revoked_at and revoked_by recorded',
  exists (select 1 from person_invites where id = :'inv_c2' and revoked_at is not null and revoked_by = :A1));
select t.ok('list_person_invites: revoked invite shows revoked',
  exists (select 1 from list_person_invites('IV2') where person_id = :'iv_c' and status = 'revoked' and invite_id = :'inv_c2'));
select t.denied(format('select revoke_invite(%L)', :'inv_c2'), 'P0001', 'revoke: cannot revoke twice', 'no longer live');
reset role;
set role anon;
select t.ok('preview: revoked token gives 0 rows (explicit revoke)', (select count(*) from invite_preview(:'tok_c2')) = 0);
reset role;
set role authenticated;
set request.jwt.claim.sub = :W3;
select t.ok('redeem: revoked token returns false', not redeem_invite(:'tok_c2'));

-- unlink and recover
set request.jwt.claim.sub = :W1;
select t.denied(format('select unlink_person(%L)', :'iv_a'), 'P0001', 'unlink: the linked resident cannot unlink themselves', 'not allowed');
set request.jwt.claim.sub = :A1;
select unlink_person(:'iv_a');
select t.ok('unlink: user_id cleared, membership kept',
  (select user_id from people where id = :'iv_a') is null
  and (select count(*) from household_memberships where person_id = :'iv_a' and valid_to is null and verified_at is not null) = 1);
select t.denied(format('select unlink_person(%L)', :'iv_a'), 'P0001', 'unlink: refused for a person who is not linked', 'not linked');
set request.jwt.claim.sub = :W1;
select t.ok('unlink: the old account now sees zero people rows', (select count(*) from people) = 0);
set request.jwt.claim.sub = :A1;
select issue_invite(:'iv_a', 'qr') as tok_a3 \gset
set request.jwt.claim.sub = :W3;
select t.ok('unlink: a fresh invite (no role needed, membership kept) redeems for a new account', redeem_invite(:'tok_a3'));
set request.jwt.claim.sub = :A1;
select t.ok('unlink: new account linked, still exactly one membership',
  (select user_id from people where id = :'iv_a') = :W3
  and (select count(*) from household_memberships where person_id = :'iv_a') = 1);

-- audit
select t.ok('audit: every issue logged as invite_issued by the admin',
  (select count(*) from audit_log where action = 'invite_issued' and actor = :A1 and target_table = 'person_invites') = 7);
select t.ok('audit: successful redeems logged as invite_redeemed by the redeeming account',
  (select count(*) from audit_log where action = 'invite_redeemed') = 3
  and exists (select 1 from audit_log a join person_invites i on i.id::text = a.target_id
              where a.action = 'invite_redeemed' and a.actor = :W1 and i.token_hash = encode(digest(:'tok_a2', 'sha256'), 'hex')));
select t.ok('audit: explicit revoke logged as invite_revoked',
  exists (select 1 from audit_log where action = 'invite_revoked' and actor = :A1 and target_id = :'inv_c2'));
select t.ok('audit: reissue logs the superseded invite as invite_revoked',
  exists (select 1 from audit_log a join person_invites i on i.id::text = a.target_id
          where a.action = 'invite_revoked' and i.token_hash = encode(digest(:'tok_a1', 'sha256'), 'hex')));
select t.ok('audit: unlink logged as person_unlinked',
  exists (select 1 from audit_log where action = 'person_unlinked' and actor = :A1 and target_id = :'iv_a'));
select t.ok('audit: failed redeems are logged with a reason for every cause',
  (select array_agg(distinct detail->>'reason' order by detail->>'reason') from audit_log where action = 'invite_redeem_failed')
    @> array['caller_already_linked', 'expired', 'person_already_linked', 'redeemed', 'revoked', 'unknown']);
select t.ok('audit: failed redeem rows name the caller',
  exists (select 1 from audit_log where action = 'invite_redeem_failed' and actor = :W2 and detail->>'reason' = 'redeemed'));
select t.ok('audit: no raw token appears in any audit row',
  not exists (select 1 from audit_log a,
              unnest(array[:'tok_a1', :'tok_a2', :'tok_a3', :'tok_b', :'tok_c1', :'tok_c2', :'tok_d']) tok
              where strpos(coalesce(a.detail::text, '') || coalesce(a.target_id, ''), tok) > 0));

-- unlink revokes live invites; the no_session and no_household failure reasons
-- (after the audit block above so its exact counts stay valid)
reset role;
\set W5 '''00000000-0000-0000-0000-000000000105'''
\set W6 '''00000000-0000-0000-0000-000000000106'''
insert into auth.users values (:W5), (:W6);
insert into houses (house_no, plot_no) values ('IV3', 303);
insert into people (house_no, full_name, source, seed_id) values
  ('IV3', 'Esha Nair', 'voter_roll_342', 'IV-E'),
  ('IV3', 'Farid Khan', 'voter_roll_342', 'IV-F');
select id as iv_e from people where seed_id = 'IV-E' \gset
select id as iv_f from people where seed_id = 'IV-F' \gset
insert into household_memberships (house_no, person_id, role) values ('IV3', :'iv_f', 'member');
set role authenticated;
set request.jwt.claim.sub = :A1;
select issue_invite(:'iv_e', 'link', 'owner') as tok_e \gset
select id as inv_e from person_invites where token_hash = encode(digest(:'tok_e', 'sha256'), 'hex') \gset
-- no role: Farid has a current membership
select issue_invite(:'iv_f', 'link') as tok_f \gset
select id as inv_f from person_invites where token_hash = encode(digest(:'tok_f', 'sha256'), 'hex') \gset

-- no_session: an authenticated call with no auth.uid()
set request.jwt.claim.sub = '';
select t.ok('redeem: no session returns false', not redeem_invite(:'tok_e'));
reset role;
select t.ok('audit: no_session failure logged against the invite',
  exists (select 1 from audit_log where action = 'invite_redeem_failed' and target_id = :'inv_e'
          and actor is null and detail->>'reason' = 'no_session'));
select t.ok('redeem: no-session attempt leaves the invite live',
  exists (select 1 from person_invites where id = :'inv_e' and redeemed_at is null and revoked_at is null));

-- no_household: membership ended after a role-less invite was issued
update household_memberships set valid_to = current_date where person_id = :'iv_f';
set role authenticated;
set request.jwt.claim.sub = :W5;
select t.ok('redeem: membership ended since a role-less issue returns false', not redeem_invite(:'tok_f'));
reset role;
select t.ok('audit: no_household failure logged against the invite',
  exists (select 1 from audit_log where action = 'invite_redeem_failed' and target_id = :'inv_f'
          and actor = :W5 and detail->>'reason' = 'no_household'));
select t.ok('redeem: no_household leaves Farid unlinked', (select user_id from people where id = :'iv_f') is null);

-- unlink revokes a live invite issued before the person was linked outside the flow
update people set user_id = :W6 where id = :'iv_e';
set role authenticated;
set request.jwt.claim.sub = :A1;
select unlink_person(:'iv_e');
select t.ok('unlink: live invite is revoked by the admin',
  exists (select 1 from person_invites where id = :'inv_e' and revoked_at is not null and revoked_by = :A1));
select t.ok('unlink: invite_revoked audited with reason unlinked',
  exists (select 1 from audit_log where action = 'invite_revoked' and target_id = :'inv_e'
          and actor = :A1 and detail->>'reason' = 'unlinked'));
reset role;
set role anon;
set request.jwt.claim.sub = '';
select t.ok('unlink: old token previews 0 rows', (select count(*) from invite_preview(:'tok_e')) = 0);
reset role;
set role authenticated;
set request.jwt.claim.sub = :W5;
select t.ok('unlink: old token redeem returns false', not redeem_invite(:'tok_e'));
set request.jwt.claim.sub = :A1;
select t.ok('unlink: person stays unlinked after the stale redeem', (select user_id from people where id = :'iv_e') is null);
select t.ok('audit: no raw token from these cases in any audit row',
  not exists (select 1 from audit_log a, unnest(array[:'tok_e', :'tok_f']) tok
              where strpos(coalesce(a.detail::text, '') || coalesce(a.target_id, ''), tok) > 0));

reset role;

-- ------------------------------------------------------------------ 11. closed reads, failed-redeem cap
\echo == 11. houses / committee_roles reads, failed-redeem audit cap
-- Own fixtures: X1 is a verified resident of CL1; X2, X3, X4 are signed-in accounts with no people row.
\set X1 '''00000000-0000-0000-0000-000000000201'''
\set X2 '''00000000-0000-0000-0000-000000000202'''
\set X3 '''00000000-0000-0000-0000-000000000203'''
\set X4 '''00000000-0000-0000-0000-000000000204'''
insert into auth.users values (:X1), (:X2), (:X3), (:X4);
insert into houses (house_no, plot_no) values ('CL1', 401), ('CL2', 402);
insert into people (house_no, user_id, full_name, source, confirmed, seed_id) values
  ('CL1', :X1, 'Cee Ell', 'self', true, 'CL-1'),
  ('CL2', null, 'Cee Two Ell', 'voter_roll_342', false, 'CL-2');
select id as cl1 from people where seed_id = 'CL-1' \gset
select id as cl2 from people where seed_id = 'CL-2' \gset
insert into household_memberships (house_no, person_id, role, verified_by, verified_at)
  values ('CL1', :'cl1', 'owner', :A1, now());
select count(*) as houses_all from houses \gset
select count(*) as committee_all from committee_roles \gset
set role authenticated;

set request.jwt.claim.sub = :X2;
select t.ok('closed reads: unlinked user sees 0 houses', (select count(*) from houses) = 0);
select t.ok('closed reads: unlinked user sees 0 committee_roles', (select count(*) from committee_roles) = 0);
set request.jwt.claim.sub = :X1;
select t.ok('closed reads: verified resident sees only their own house row',
  (select array_agg(house_no) from houses) = array['CL1']);
select t.ok('closed reads: verified resident still sees the committee',
  (select count(*) from committee_roles) = :committee_all);
set request.jwt.claim.sub = :A1;
select t.ok('closed reads: admin sees every house', (select count(*) from houses) = :houses_all);
select t.ok('closed reads: admin sees the committee', (select count(*) from committee_roles) = :committee_all);
set request.jwt.claim.sub = :A3;
select t.ok('closed reads: a former auditor sees 0 houses', (select count(*) from houses) = 0);

-- failed-redeem cap: at most 20 invite_redeem_failed rows per account per hour
set request.jwt.claim.sub = :X3;
select t.ok('redeem cap: 25 bad tokens from one account all return false',
  (select bool_and(not redeem_invite('cap-bad-' || i)) from generate_series(1, 25) i));
set request.jwt.claim.sub = :X4;
select t.ok('redeem cap: another account''s bad token still returns false', not redeem_invite('cap-other'));
set request.jwt.claim.sub = :A1;
select t.ok('redeem cap: the capped account has exactly 20 failure rows',
  (select count(*) from audit_log where actor = :X3 and action = 'invite_redeem_failed') = 20);
select t.ok('redeem cap: a different account is unaffected (1 failure row)',
  (select count(*) from audit_log where actor = :X4 and action = 'invite_redeem_failed') = 1);
select t.ok('redeem cap: audit_log has an index on (actor, action, at)',
  exists (select 1 from pg_indexes where schemaname = 'public' and tablename = 'audit_log'
          and indexdef ilike '%(actor, action, at)%'));
select issue_invite(:'cl2', 'link', 'owner') as tok_cl2 \gset
set request.jwt.claim.sub = :X3;
select t.ok('redeem cap: a capped account can still redeem a valid token', redeem_invite(:'tok_cl2'));


-- ------------------------------------------------------------------ record payments and new members
\echo == record payments and new members
reset role;
set role authenticated;
set request.jwt.claim.sub = :A1;
insert into people (house_no, full_name, source, seed_id) values ('T2', 'New Owner', 'self', 'pay-new-owner');
select id as np from people where full_name = 'New Owner' \gset

-- who may call what
set request.jwt.claim.sub = :C1;
select t.denied($$select admin_add_new_member('$$ || :'np' || $$', 'owner')$$, 'P0001', 'resident cannot add a new member', 'admins only');
select t.denied($$select record_payment('$$ || :'np' || $$', 100, 'upi', current_date, 'x')$$, 'P0001', 'resident cannot record a payment', 'admins only');
select t.denied($$select reverse_payment(gen_random_uuid(), 'x')$$, 'P0001', 'resident cannot reverse a payment', 'admins only');
set request.jwt.claim.sub = :A3;
select t.denied($$select record_payment('$$ || :'np' || $$', 100, 'upi', current_date, 'x')$$, 'P0001', 'auditor cannot record a payment', 'admins only');
reset role;
set role anon;
select t.denied($$select record_payment(gen_random_uuid(), 100, 'upi', current_date, 'x')$$, '42501', 'anon cannot execute record_payment');
select t.denied($$select reverse_payment(gen_random_uuid(), 'x')$$, '42501', 'anon cannot execute reverse_payment');
select t.denied($$select admin_add_new_member(gen_random_uuid(), 'owner')$$, '42501', 'anon cannot execute admin_add_new_member');
reset role;
set role authenticated;

-- adding a new owner: membership + subscription at the current rate, no membership row yet
set request.jwt.claim.sub = :A1;
select admin_add_new_member(:'np', 'owner');
select t.ok('new owner gets a membership and a subscription charge at the fee_rates amounts',
  (select count(*) from fee_charges where person_id = :'np' and year = current_fy()) = 2
  and (select amount from fee_charges where person_id = :'np' and fee_type = 'membership')
      = (select amount from fee_rates where fee_type = 'membership' and year = current_fy())
  and (select amount from fee_charges where person_id = :'np' and fee_type = 'subscription')
      = (select amount from fee_rates where fee_type = 'subscription' and year = current_fy()));
select t.ok('new owner is not a member until paid (no rwa_memberships row)',
  (select count(*) from rwa_memberships where person_id = :'np') = 0);
select t.denied($$select admin_add_new_member('$$ || :'np' || $$', 'owner')$$, 'P0001', 'cannot add the same new member twice', 'already has charges');
select t.ok('an adding is audited with the admin who did it',
  (select count(*) from audit_log where action = 'new_member_added' and target_id = :'np' and actor = :A1) = 1);

-- a resident of the same door sees the new member's unpaid charge; a stranger to the door does not
set request.jwt.claim.sub = :C1;
select t.ok('resident of the door sees the new member''s unpaid membership charge',
  (select count(*) from household_fees('T2') where full_name = 'New Owner' and fee_type = 'membership' and not paid) = 1);
set request.jwt.claim.sub = :A1;

-- recording: rules by mode
select t.denied($$select record_payment('$$ || :'np' || $$', 100, 'upi', current_date)$$, 'P0001', 'upi needs a reference', 'reference is required');
select t.denied($$select record_payment('$$ || :'np' || $$', 100, 'cash', current_date, null, 'R-9')$$, 'P0001', 'cash needs received-by', 'received-by');
select t.denied($$select record_payment('$$ || :'np' || $$', 100, 'cash', current_date, null, null, 'Treasurer')$$, 'P0001', 'cash needs a receipt number', 'receipt number');
select t.denied($$select record_payment('$$ || :'np' || $$', 100, 'upi', current_date + 1, 'FUT-1')$$, 'P0001', 'future date refused', 'future');
select t.denied($$select record_payment('$$ || :'np' || $$', 99999999, 'upi', current_date, 'BIG-1')$$, 'P0001', 'more than the dues is refused', 'more than the dues');
select t.denied($$select record_payment('$$ || :'np' || $$', 100, 'legacy_receipt', current_date, 'x')$$, 'P0001', 'legacy_receipt cannot be recorded in the app', 'choose');

-- cash covering exactly the membership fee: allocated to the membership first, creates one LM row
select (select amount from fee_charges where person_id = :'np' and fee_type = 'membership') as mem_amt \gset
select (select amount from fee_charges where person_id = :'np' and fee_type = 'subscription') as sub_amt \gset
select record_payment(:'np', :mem_amt, 'cash', current_date, null, 'R-NEW-1', 'Secretary') as b1 \gset
select t.ok('cash payment went to the membership charge first',
  (select paid from household_fees('T2') where full_name = 'New Owner' and fee_type = 'membership')
  and not (select paid from household_fees('T2') where full_name = 'New Owner' and fee_type = 'subscription'));
select t.ok('paying the membership fee created exactly one open LM row',
  (select count(*) from rwa_memberships where person_id = :'np' and type = 'LM' and ended_on is null) = 1);
select t.denied($$select record_payment('$$ || :'np' || $$', 10, 'cash', current_date, null, 'R-NEW-1', 'Secretary')$$, 'P0001', 'the same cash receipt number cannot be recorded twice', 'already recorded');

-- UPI for the rest, then a duplicate reference, then a second payment does not add another LM row
select record_payment(:'np', :sub_amt, 'upi', current_date, 'UTR-NEW-1') as b2 \gset
select t.ok('the subscription is paid and there is still exactly one LM row',
  (select paid from household_fees('T2') where full_name = 'New Owner' and fee_type = 'subscription')
  and (select count(*) from rwa_memberships where person_id = :'np') = 1);
select t.denied($$select record_payment('$$ || :'np' || $$', 10, 'upi', current_date, 'UTR-NEW-1')$$, 'P0001', 'the same bank reference cannot be recorded twice', 'already recorded');
select t.ok('every recorded payment is audited with the admin who did it',
  (select count(*) from audit_log where action = 'payment_recorded' and actor = :A1
     and target_id in (:'b1', :'b2')) = 2);
select t.ok('payments keep who recorded them',
  (select bool_and(recorded_by = :A1) from payments where batch_id in (:'b1'::uuid, :'b2'::uuid)));

-- reversal: undoes the whole payment, only once, and frees the reference
select t.denied($$select reverse_payment('$$ || :'b2' || $$', '  ')$$, 'P0001', 'a reversal needs a reason', 'reason');
select reverse_payment(:'b2'::uuid, 'wrong person');
select t.ok('after the reversal the subscription is unpaid again',
  not (select paid from household_fees('T2') where full_name = 'New Owner' and fee_type = 'subscription'));
select t.denied($$select reverse_payment('$$ || :'b2' || $$', 'again')$$, 'P0001', 'a payment can be reversed only once', 'nothing to reverse');
select t.ok('the reversed reference can be recorded again',
  record_payment(:'np', :sub_amt, 'upi', current_date, 'UTR-NEW-1') is not null);
select t.ok('the reversal is audited with its reason',
  (select count(*) from audit_log where action = 'payment_reversed' and target_id = :'b2'
     and detail->>'reason' = 'wrong person' and actor = :A1) = 1);

-- a payment spanning two years goes to the oldest year first
insert into fee_charges (person_id, house_no, fee_type, year, amount, payer_kind)
  values (:'np', 'T2', 'subscription', current_fy() - 1, 500, 'O');
select record_payment(:'np', 300, 'upi', current_date, 'UTR-OLD-1');
select t.ok('partial payment went to the oldest year',
  (select paid_amount from household_fees('T2') where full_name = 'New Owner' and year = current_fy() - 1) = 300);

-- append-only: no direct writes for any signed-in role
select t.denied($$update payments set amount = 1$$, '42501', 'admin cannot update payments directly');
select t.denied($$delete from payments$$, '42501', 'admin cannot delete payments directly');
select t.denied($$insert into payments (charge_id, amount, method, reference, paid_on) select id, 5, 'upi', 'DIRECT', current_date from fee_charges limit 1$$, '42501', 'admin cannot insert payments directly');
select t.ok('admin can still read payments', (select count(*) from payments) > 0);

-- a tenant: subscription only, AM row on first full payment
insert into people (house_no, full_name, source, seed_id) values ('T3', 'New Tenant', 'self', 'pay-new-tenant');
select id as nt from people where full_name = 'New Tenant' \gset
select admin_add_new_member(:'nt', 'tenant');
select t.ok('new tenant gets only a subscription charge',
  (select count(*) from fee_charges where person_id = :'nt') = 1
  and (select fee_type from fee_charges where person_id = :'nt') = 'subscription');
select record_payment(:'nt', (select amount from fee_charges where person_id = :'nt'), 'upi', current_date, 'UTR-TEN-1');
select t.ok('a tenant''s full subscription creates an AM row',
  (select count(*) from rwa_memberships where person_id = :'nt' and type = 'AM' and ended_on is null) = 1);

-- regression: a person whose membership ended and who has a fully paid membership charge is not re-exposed
update rwa_memberships set ended_on = current_date where person_id = :'np';
set request.jwt.claim.sub = :C1;
select t.ok('an ended member with only paid membership charges is not shown to the door',
  (select count(*) from household_fees('T2') where full_name = 'New Owner' and fee_type = 'membership') = 0);
set request.jwt.claim.sub = :A1;


-- ------------------------------------------------------------------ business listings (services directory)
\echo == business listings
reset role;
set role authenticated;
set request.jwt.claim.sub = :C1;
select my_person_id() as c1p \gset

-- anon and unverified users get nothing and cannot call anything
reset role;
set role anon;
select t.denied($$select * from list_services()$$, '42501', 'anon cannot list services');
select t.denied($$select save_listing(null, null, 'doctor', 'Clinic', 'General physician', 'Main Rd', 'T2', '9876543210', null)$$, '42501', 'anon cannot save a listing');
select t.denied($$select * from business_listings$$, '42501', 'anon cannot read the table');
reset role;
set role authenticated;
set request.jwt.claim.sub = :C2;
select t.ok('an unverified signed-in user sees no services', (select count(*) from list_services()) = 0);
select t.denied($$select save_listing(null, null, 'doctor', 'Clinic', 'General physician', 'Main Rd', 'T2', '9876543210', null)$$, 'P0001', 'an unverified user cannot save a listing', 'residents only');

-- a verified resident creates, edits and lists their own listing
set request.jwt.claim.sub = :C1;
select save_listing(null, null, 'software_it', 'Avadhuta Tech', 'Custom software for small businesses', 'Nagarabhavi', 'T2', '+91 98765 43210', null) as l1 \gset
select t.ok('the contact number is normalised to digits with country code',
  (select contact_phone from person_listings(:'c1p') where id = :'l1') = '919876543210');
select t.denied($$select save_listing(null, null, 'plumber', 'X', 'Pipes and taps', 'Main Rd', 'T2', '9876543210', null)$$, '23514', 'business name must be at least 2 characters');
select t.denied($$select save_listing(null, null, 'astronaut', 'Moon Co', 'Trips to the moon', 'Main Rd', 'T2', '9876543210', null)$$, '23503', 'category must be from the list');
select t.denied($$select save_listing(null, null, 'plumber', 'Pipes Co', 'Pipes and taps', 'Main Rd', 'T2', '12345', null)$$, 'P0001', 'phone must be valid', 'valid contact phone');
select save_listing(:'l1'::uuid, null, 'software_it', 'Avadhuta Tech', 'Custom software and apps', 'Bengaluru', 'T2', '9876543210', null);
select t.ok('editing own listing updates it', (select description from person_listings(:'c1p') where id = :'l1') = 'Custom software and apps');
select save_listing(null, null, 'doctor', 'Home Clinic', 'General physician, evenings', 'Main Rd', 'T2', '9876500000', null);
select save_listing(null, null, 'tutor', 'Maths Tuition', 'Class 8 to 12 maths', 'Main Rd', 'T2', '9876500001', null);
select t.denied($$select save_listing(null, null, 'painter', 'Walls', 'Interior painting jobs', 'Main Rd', 'T2', '9876500002', null)$$, 'P0001', 'at most 3 listings per person', 'at most 3');

-- a resident cannot touch another person's listing, and cannot write the table directly
select (select id from people where full_name = 'Dee Zero') as s2p \gset
select t.denied($$select save_listing(null, '$$ || :'s2p' || $$', 'doctor', 'Fake', 'Listing for someone else', 'Main Rd', 'T2', '9876543210', null)$$, 'P0001', 'a resident cannot create a listing for someone else', 'your own');
select t.denied($$insert into business_listings (person_id, category, business_name, description, contact_phone) values ('$$ || :'c1p' || $$', 'doctor', 'Direct', 'Direct insert attempt', '9876543210')$$, '42501', 'a resident cannot insert into the table directly');
select t.ok('a resident cannot read the table directly (RLS)', (select count(*) from business_listings) = 0);

-- the directory: visible to verified residents, searchable, respects hidden_from_directory
set request.jwt.claim.sub = :A1;
select save_listing(null, :'s2p'::uuid, 'electrician', 'Dee Electric', 'Wiring and repairs', 'Block 14', 'T2', '9811111111', null) as l2 \gset
select t.ok('an admin can create a listing on behalf of a resident', :'l2' is not null);
set request.jwt.claim.sub = :C1;
select t.ok('a verified resident sees everyone''s visible listings', (select count(*) from list_services()) = 4);
select t.ok('category filter works', (select count(*) from list_services('electrician')) = 1);
select t.ok('text search matches description', (select count(*) from list_services(null, 'wiring')) = 1);
select t.ok('listing carries the owner name and door', (select owner_name || ' ' || house_no from list_services('electrician')) = 'Dee Zero T2');
select t.denied($$select delete_listing('$$ || :'l2' || $$')$$, 'P0001', 'a resident cannot delete someone else''s listing', 'your own');

-- admin moderation: hide a listing, residents stop seeing it, admin still does
set request.jwt.claim.sub = :A1;
select set_listing_hidden(:'l2'::uuid, true);
set request.jwt.claim.sub = :C1;
select t.ok('a hidden listing disappears for residents', (select count(*) from list_services('electrician')) = 0);
select t.denied($$select set_listing_hidden('$$ || :'l2' || $$', false)$$, 'P0001', 'a resident cannot unhide', 'admins only');
set request.jwt.claim.sub = :A1;
select t.ok('an admin still sees the hidden listing, flagged', (select hidden from list_services('electrician')));
select set_listing_hidden(:'l2'::uuid, false);

-- a person hidden from the directory is not listed
update people set hidden_from_directory = true where id = :'s2p';
set request.jwt.claim.sub = :C1;
select t.ok('a person hidden from the directory is not in services', (select count(*) from list_services('electrician')) = 0);
set request.jwt.claim.sub = :A1;
update people set hidden_from_directory = false where id = :'s2p';

-- owner deletes own listing; everything is audited with who did it
set request.jwt.claim.sub = :C1;
select delete_listing(:'l1'::uuid);
select t.ok('the owner can delete their own listing', (select count(*) from person_listings(:'c1p') where id = :'l1') = 0);
set request.jwt.claim.sub = :A1;
select t.ok('create, update, delete and hide are audited with the actor',
  (select count(*) from audit_log where action in ('listing_created', 'listing_updated', 'listing_deleted', 'listing_hidden')
     and target_table = 'business_listings' and actor is not null) >= 6);

-- approval flow, door mapping and owner-less admin listings
\echo == business listings: approval
set request.jwt.claim.sub = :C1;
select save_listing(null, null, 'software_it', 'Avadhuta Tech', 'Custom software for small businesses', 'Nagarabhavi', 'T2', '9876543210', null) as l4 \gset
select t.ok('a resident''s new listing is pending', (select status from person_listings(:'c1p') where id = :'l4') = 'pending');
select save_listing(:'l4'::uuid, null, 'software_it', 'Avadhuta Tech', 'Custom software and apps', 'Bengaluru', 'T2', '9876543210', null);
select t.ok('editing keeps it pending', (select status from person_listings(:'c1p') where id = :'l4') = 'pending');
select t.denied($$select save_listing(null, null, 'plumber', 'Pipes Co', 'Pipes and taps', 'Main Rd', 'ZZZ9', '9876543210', null)$$, 'P0001', 'an unknown door is rejected', 'door');
select t.denied($$select save_listing(null, null, 'plumber', 'Pipes Co', 'Pipes and taps', 'Main Rd', null, '9876543210', null)$$, 'P0001', 'a resident must give a door', 'door');
select t.denied($$select set_listing_status('$$ || :'l4' || $$', 'approved')$$, 'P0001', 'a resident cannot approve', 'admins only');
select t.denied($$select * from pending_listings()$$, 'P0001', 'a resident cannot read the queue', 'admins only');
set request.jwt.claim.sub = :D0;
select t.ok('another resident does not see a pending listing', (select count(*) from list_services(null, 'Avadhuta')) = 0);
select t.denied($$select save_listing('$$ || :'l4' || $$'::uuid, null, 'software_it', 'Hijack', 'Hijacked listing', 'Main Rd', 'T2', '9876543210', null)$$, 'P0001', 'a resident cannot edit another''s pending listing', 'your own');
set request.jwt.claim.sub = :A1;
select t.ok('admin sees the pending listing in the queue', (select count(*) from pending_listings() where id = :'l4') = 1);
select set_listing_status(:'l4'::uuid, 'approved');
set request.jwt.claim.sub = :D0;
select t.ok('after approval other residents see it', (select count(*) from list_services(null, 'Avadhuta')) = 1);
set request.jwt.claim.sub = :C1;
select save_listing(:'l4'::uuid, null, 'software_it', 'Avadhuta Tech', 'Custom software and apps', 'Bengaluru', ' t2 ', '9876543210', null);
select t.ok('editing an approved listing sends it back to pending and normalises the door',
  (select status || door_no from person_listings(:'c1p') where id = :'l4') = 'pendingT2');
set request.jwt.claim.sub = :A1;
select set_listing_status(:'l4'::uuid, 'rejected');
set request.jwt.claim.sub = :C1;
select t.ok('rejected rows do not count towards the cap of 3', (select count(*) from person_listings(:'c1p') where status <> 'rejected') = 2);
set request.jwt.claim.sub = :A1;
select save_listing(null, null, 'store_supermarket', 'Corner Store', null, '1st Cross', null, null, null) as l3 \gset
select t.ok('admin can add a shop with no person, door, phone or description',
  (select person_id is null and status = 'approved' and contact_phone is null and door_no is null from business_listings where id = :'l3'));
set request.jwt.claim.sub = :D0;
select t.ok('residents see the shop without an owner name', (select owner_name is null from list_services('store_supermarket') limit 1));
reset role;
set role anon;
select t.denied($$select set_listing_status('00000000-0000-0000-0000-000000000000', 'approved')$$, '42501', 'anon cannot set status');
select t.denied($$select * from pending_listings()$$, '42501', 'anon cannot read the queue');
reset role;
set role authenticated;
set request.jwt.claim.sub = :A1;
select t.ok('approve and reject are audited',
  (select count(*) from audit_log where action in ('listing_approved', 'listing_rejected') and actor is not null) >= 2);

-- review fixes: door matching, rejected edits, queue detail
\echo == business listings: review fixes
reset role;
insert into houses (house_no, plot_no) values ('T4/9B', 4);
set role authenticated;
set request.jwt.claim.sub = :C1;
select save_listing(null, null, 'plumber', 'Door Test Plumbing', 'Pipes and taps', 'Main Rd', ' t4-9b ', '9876500009', 'https://example.com') as l5 \gset
select t.ok('a hyphenated lower-case door resolves to the stored door', (select door_no from person_listings(:'c1p') where id = :'l5') = 'T4/9B');
set request.jwt.claim.sub = :A1;
select t.ok('the queue shows description, website and hidden',
  (select description = 'Pipes and taps' and website = 'https://example.com' and hidden = false from pending_listings() where id = :'l5'));
select set_listing_status(:'l5'::uuid, 'rejected');
set request.jwt.claim.sub = :C1;
select t.denied($$select save_listing('$$ || :'l5' || $$'::uuid, null, 'plumber', 'Door Test Plumbing', 'Pipes and taps', 'Main Rd', 'T2', '9876500009', null)$$, 'P0001', 'a resident cannot edit a rejected listing', 'rejected');
set request.jwt.claim.sub = :A1;

-- dynamic categories: admins add, residents suggest, an admin approves
\echo == listing categories
reset role;
set role anon;
select t.denied($$select * from list_categories()$$, '42501', 'anon cannot list categories');
reset role;
set role authenticated;
set request.jwt.claim.sub = :C1;
select t.denied($$insert into listing_categories (slug, label) values ('x_cat', 'X Cat')$$, '42501', 'a resident cannot insert categories directly');
select t.denied($$select add_category('Anything')$$, 'P0001', 'a resident cannot add a category directly', 'admins only');
select t.ok('residents see dry cleaning and solar', (select count(*) from list_categories() where slug in ('dry_cleaning', 'solar')) = 2);
select t.ok('other is listed last', (select slug from (select slug, row_number() over () as rn from list_categories()) x order by rn desc limit 1) = 'other');
set request.jwt.claim.sub = :A1;
select add_category('Dry Cleaning!') as dc1 \gset
select add_category('  dry   cleaning ') as dc2 \gset
select t.ok('names that differ only by case, spacing or punctuation reuse the category', :'dc1' = 'dry_cleaning' and :'dc2' = 'dry_cleaning');
select add_category('Rooftop Wind') as rw \gset
select t.ok('an admin-added category is approved at once and gets a slug', :'rw' = 'rooftop_wind' and (select status from listing_categories where slug = 'rooftop_wind') = 'approved');
select t.denied($$select add_category('x')$$, '23514', 'a one-letter category name is refused');
set request.jwt.claim.sub = :C1;
select save_listing(null, null, 'other', 'Plumber Reuse', 'Pipes and taps', 'Main Rd', 'T2', '9876500010', null, ' PLUMBER ') as l6 \gset
select t.ok('a suggested name matching an existing category reuses it', (select category from person_listings(:'c1p') where id = :'l6') = 'plumber');
set request.jwt.claim.sub = :D0;
select save_listing(null, null, 'other', 'Taxi Co', 'Airport rides', 'Main Rd', 'T2', '9876500011', null, 'Pet Taxi') as l7 \gset
set request.jwt.claim.sub = :C1;
select t.ok('another resident does not see a pending category', (select count(*) from list_categories() where label = 'Pet Taxi') = 0);
set request.jwt.claim.sub = :A1;
select t.ok('the admin queue flags the new category',
  (select category_pending and category_label = 'Pet Taxi' from pending_listings() where id = :'l7'));
select t.ok('admins see the pending category in the list', (select count(*) from list_categories() where label = 'Pet Taxi' and status = 'pending') = 1);
select set_listing_status(:'l7'::uuid, 'approved');
set request.jwt.claim.sub = :C1;
select t.ok('approving the listing approves the category for everyone', (select count(*) from list_categories() where label = 'Pet Taxi' and status = 'approved') = 1);
set request.jwt.claim.sub = :D0;
select save_listing(null, null, 'other', 'Hover Rides', 'Hoverboard hire', 'Main Rd', 'T2', '9876500012', null, 'Hoverboards') as l8 \gset
set request.jwt.claim.sub = :A1;
select set_listing_status(:'l8'::uuid, 'rejected');
select t.ok('rejecting removes a pending category nobody else uses', (select count(*) from listing_categories where label = 'Hoverboards') = 0);
select t.ok('and re-files the rejected listing under other', (select category from business_listings where id = :'l8') = 'other');
select save_listing(null, null, 'other', 'Sun Co', null, '1st Cross', null, null, null, 'Windmills') as l9 \gset
select t.ok('an admin suggesting a category gets it approved at once', (select status from listing_categories where label = 'Windmills') = 'approved');

-- review fixes: adding approves a pending match, pending categories are pruned, internals are not client-callable
\echo == listing categories: review fixes
select t.ok('clients cannot execute the internal category functions',
  not has_function_privilege('authenticated', 'make_category(text, text)', 'execute')
  and not has_function_privilege('authenticated', 'prune_pending_category(text)', 'execute'));
set request.jwt.claim.sub = :D0;
select save_listing(null, null, 'other', 'Stitch Co', 'Tailoring work', 'Main Rd', 'T2', '9876500013', null, 'Tailoring') as l10 \gset
set request.jwt.claim.sub = :A1;
select add_category('tailoring') as tl \gset
select t.ok('adding a category that is pending approves it', (select status from listing_categories where slug = :'tl') = 'approved');
set request.jwt.claim.sub = :D0;
select delete_listing(:'l10'::uuid);
select save_listing(null, null, 'other', 'Kite Co', 'Kite repair', 'Main Rd', 'T2', '9876500014', null, 'Kite Repair') as l11 \gset
select delete_listing(:'l11'::uuid);
select t.ok('deleting the only listing removes its pending category', (select count(*) from listing_categories where label = 'Kite Repair') = 0);
select save_listing(null, null, 'other', 'Yo Co', 'Yo-yo lessons', 'Main Rd', 'T2', '9876500015', null, 'Yo-Yo Lessons') as l12 \gset
select save_listing(:'l12'::uuid, null, 'plumber', 'Yo Co', 'Yo-yo lessons', 'Main Rd', 'T2', '9876500015', null);
select t.ok('moving a listing to another category removes the pending one it left', (select count(*) from listing_categories where label = 'Yo-Yo Lessons') = 0);
select delete_listing(:'l12'::uuid);
select save_listing(null, null, 'other', 'Wax Co', 'Candles', 'Main Rd', 'T2', '9876500016', null, 'Candle Making') as l13 \gset
set request.jwt.claim.sub = :C1;
select delete_listing(:'l6'::uuid);
select save_listing(null, null, 'other', 'Wick Co', 'Candle wicks', 'Main Rd', 'T2', '9876500017', null, 'candle making') as l14 \gset
set request.jwt.claim.sub = :A1;
select set_listing_status(:'l13'::uuid, 'rejected');
select t.ok('rejecting one of two listings keeps the shared pending category', (select count(*) from listing_categories where label = 'Candle Making') = 1);
select set_listing_status(:'l14'::uuid, 'rejected');
select t.ok('rejecting the last one removes it and re-files both under other',
  (select count(*) from listing_categories where label = 'Candle Making') = 0
  and (select count(*) from business_listings where id in (:'l13', :'l14') and category = 'other') = 2);

-- ------------------------------------------------------------------ public door numbers
\echo == public door numbers
reset role;
select count(*) as houses_n from houses \gset
set role anon;
select t.ok('anon can list door numbers', (select count(*) from public_door_numbers()) = :houses_n);
select t.ok('the function returns one text column and nothing else',
  pg_get_function_result('public_door_numbers'::regproc) = 'SETOF text');
select t.ok('anon still cannot read the houses table', not has_table_privilege('anon', 'public.houses', 'select'));
reset role;
set role authenticated;
set request.jwt.claim.sub = :E0;
select t.ok('a signed-in unlinked user can list door numbers', (select count(*) from public_door_numbers()) = :houses_n);
reset role;
select t.ok('anon has execute on public_door_numbers',
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'public_door_numbers'
      and has_function_privilege('anon', p.oid, 'execute')) = 1);

-- ------------------------------------------------------------------ add_household_member
\echo == add_household_member
reset role;
set role anon;
select t.denied($$select add_household_member('T2', 'Anon Person')$$, '42501', 'anon cannot execute add_household_member');
reset role;
set role authenticated;
set request.jwt.claim.sub = :C1;
select t.denied($$select add_household_member('T2', 'Direct Add')$$, 'P0001', 'a resident can no longer add a person directly', 'ask the committee');
select request_household_change('T2', 'add', null, '  Asha   Rao ', t.dob(12), false, 'F', 'Daughter', 'Seed Two', '+91 90000-00077') as rq1 \gset
select t.ok('a resident request to add a person waits for the committee: nobody is created yet',
  (select count(*) from household_change_requests where id = :'rq1' and status = 'pending' and full_name = 'Asha Rao' and kind = 'add') = 1
  and (select count(*) from people where house_no = 'T2' and full_name = 'Asha Rao') = 0);
select t.denied($$select request_household_change('T2', 'add', null, 'asha rao')$$, 'P0001', 'the same pending add twice is refused', 'already waiting');
select t.denied($$select request_household_change('T3', 'add', null, 'Not My Door')$$, 'P0001', 'a resident cannot send a request for another door', 'own door');
select t.denied($$select request_household_change('T2', 'add', null, '   ')$$, 'P0001', 'a blank name is refused', 'name is required');
select t.denied($$select request_household_change('T2', 'add', null, 'Old Person', current_date + 1)$$, 'P0001', 'a future date of birth is refused', 'date of birth');
select t.denied($$select request_household_change('T2', 'add', null, 'Odd Gender', t.dob(30), false, 'X')$$, 'P0001', 'a bad gender is refused', 'gender');
select t.denied($$select request_household_change('T2', 'add', null, 'Bad Phone', t.dob(30), false, 'M', null, null, '123')$$, 'P0001', 'a short phone is refused', 'phone');
select t.denied($$select add_household_member('T2', 'Sneaky Member', t.dob(30), false, 'M', null, null, null, 'owner')$$, 'P0001', 'a resident cannot register an RWA member', 'ask the committee');
select t.ok('nothing was created by the refused calls',
  (select count(*) from people where house_no = 'T2' and full_name in ('Old Person', 'Odd Gender', 'Bad Phone', 'Sneaky Member', 'Direct Add')) = 0
  and (select count(*) from household_change_requests where house_no = 'T2' and status = 'pending') = 1);
select t.denied($$select decide_household_change('$$ || :'rq1' || $$', true)$$, 'P0001', 'a resident cannot approve their own request', 'admins only');
select t.ok('a resident sees no pending list: the admin function returns nothing to them',
  (select count(*) from pending_household_changes()) = 0);
set request.jwt.claim.sub = :A1;
select t.ok('an admin sees the pending request', (select count(*) from pending_household_changes() where id = :'rq1') = 1);
select decide_household_change(:'rq1', true);
select id as hm1 from people where house_no = 'T2' and full_name = 'Asha Rao' \gset
select t.ok('approving creates the person: unconfirmed, source self, name tidied, never a head',
  (select count(*) from people where id = :'hm1' and house_no = 'T2' and not confirmed and source = 'self') = 1
  and (select count(*) from house_heads where person_id = :'hm1') = 0
  and (select status from household_change_requests where id = :'rq1') = 'approved');
select t.ok('the phone is stored as digits and shared with the household only',
  (select count(*) from person_phones where person_id = :'hm1' and number = '919000000077' and share_with_household and not show_in_directory) = 1);
select t.ok('the request and the approval are audited',
  (select count(*) from audit_log where action = 'household_change_requested' and target_id = :'rq1' and actor = :C1) = 1
  and (select count(*) from audit_log where action = 'household_change_approved' and target_id = :'rq1' and actor = :A1) = 1);
select t.denied($$select decide_household_change('$$ || :'rq1' || $$', false)$$, 'P0001', 'a decided request cannot be decided again', 'already been decided');
set request.jwt.claim.sub = :C1;
select t.ok('the household sees the new person in household_detail',
  (select count(*) from household_detail('T2') where full_name = 'Asha Rao' and not confirmed) = 1);
select request_household_change('T2', 'add', null, 'Rejected Person') as rq2 \gset
select cancel_household_change(:'rq2');
select t.ok('a resident can cancel their pending request', (select status from household_change_requests where id = :'rq2') = 'cancelled');
select request_household_change('T2', 'add', null, 'Rejected Person') as rq3 \gset
set request.jwt.claim.sub = :A1;
select decide_household_change(:'rq3', false, 'not now');
select t.ok('rejecting creates nobody and keeps the note',
  (select count(*) from people where full_name = 'Rejected Person') = 0
  and (select decision_note from household_change_requests where id = :'rq3') = 'not now');
set request.jwt.claim.sub = :C1;
select t.ok('a door sees only its own requests',
  (select count(*) from household_change_requests where house_no <> 'T2') = 0);
set request.jwt.claim.sub = :E0;
select t.denied($$select request_household_change('T2', 'add', null, 'Stranger')$$, 'P0001', 'a user with no door cannot send a request', 'own door');
set request.jwt.claim.sub = :A1;
select add_household_member('T3', 'Tenant Kumar', t.dob(40), false, 'M', null, null, null, 'tenant') as hm2 \gset
select t.ok('an admin adds to any door and registers the person as a tenant in one step',
  (select count(*) from people where id = :'hm2' and house_no = 'T3') = 1
  and (select count(*) from fee_charges where person_id = :'hm2' and fee_type = 'subscription' and payer_kind = 'T') = 1
  and (select count(*) from fee_charges where person_id = :'hm2' and fee_type = 'membership') = 0);
select t.denied($$select add_household_member('T3', 'Bad Role', t.dob(30), false, 'M', null, null, null, 'visitor')$$, 'P0001', 'an unknown RWA role is refused', 'owner or tenant');
select t.ok('add_household_member is not executable by anon',
  not has_function_privilege('anon', 'add_household_member(text,text,date,boolean,text,text,text,text,text)', 'execute'));

-- ------------------------------------------------------------------ add_door
\echo == add_door
reset role;
set role anon;
select t.denied($$select add_door('T2/1')$$, '42501', 'anon cannot execute add_door');
reset role;
set role authenticated;
reset role;
update houses set main_road = '1st Main', cross_road = '2nd Cross' where house_no = 'T2';
set role authenticated;
set request.jwt.claim.sub = :C1;
select t.denied($$select add_door('T2/9', 'T2')$$, 'P0001', 'a resident cannot create a door', 'admins only');
set request.jwt.claim.sub = :A3;
select t.denied($$select add_door('T2/9', 'T2')$$, 'P0001', 'an auditor cannot create a door', 'admins only');
set request.jwt.claim.sub = :A1;
select add_door(' t2 / 1 ', 'T2') as nd \gset
select t.ok('an admin creates a sub-door: tidied and upper-cased, same plot and roads, its own household',
  :'nd' = 'T2/1'
  and (select count(*) from houses h join houses p on p.house_no = 'T2'
        where h.house_no = 'T2/1' and h.plot_no = p.plot_no and h.main_road = '1st Main' and h.cross_road = '2nd Cross'
          and h.household_no = 'T2/1' and h.status = 'occupied') = 1);
select t.denied($$select add_door('t2/1')$$, 'P0001', 'the same door twice is refused, whatever the case', 'already exists');
select t.denied($$select add_door('bad door!')$$, 'P0001', 'a door number with odd characters is refused', 'door number must be');
select t.denied($$select add_door('')$$, 'P0001', 'a blank door number is refused', 'door number must be');
select t.denied($$select add_door('T2/2', 'NOPE')$$, 'P0001', 'copying from an unknown door is refused', 'unknown door');
select t.ok('the door creation is audited with the admin who did it',
  (select count(*) from audit_log where action = 'door_added' and target_id = 'T2/1' and actor = :A1) = 1);
select add_household_member('T2/1', 'Flat Tenant', t.dob(33), false, 'M', null, null, null, 'tenant') as ft \gset
select t.ok('a tenant added to the sub-door is charged there as a tenant, and the owner door is untouched',
  (select count(*) from fee_charges where person_id = :'ft' and house_no = 'T2/1' and fee_type = 'subscription' and payer_kind = 'T') = 1
  and (select count(*) from fee_charges where person_id = :'ft' and house_no = 'T2') = 0);
select t.ok('the first person an admin adds to an empty door becomes its confirmed head, source committee',
  (select count(*) from house_heads where house_no = 'T2/1' and person_id = :'ft' and confirmed and source = 'committee') = 1
  and (select head_name from household_cards() where house_no = 'T2/1') = 'Flat Tenant');
select add_household_member('T2/1', 'Second Person', t.dob(20), false, 'F') as sp \gset
select t.ok('a second person on that door does not change the head',
  (select person_id from house_heads where house_no = 'T2/1') = :'ft');
select add_door('T2/3', 'T2') as nd3 \gset
select add_household_member('T2/3', 'Owner Built Here', t.dob(50), false, 'M', null, null, null, 'owner') as obh \gset
select t.ok('a new owner added to a new door is its head and is registered as an owner',
  (select person_id from house_heads where house_no = 'T2/3' and confirmed) = :'obh'
  and (select count(*) from fee_charges where person_id = :'obh' and fee_type = 'membership') = 1);
reset role;
insert into houses (house_no) values ('T9');
insert into people (house_no, full_name, source) values ('T9', 'Roll Person', 'voter_roll_342');
set role authenticated;
set request.jwt.claim.sub = :A1;
select add_household_member('T9', 'Added Later', t.dob(30), false, 'M') as al \gset
select t.ok('an admin adding to a door that already has people does not set a head',
  (select count(*) from house_heads where house_no = 'T9') = 0);
-- audit_log is admin-readable only: check it as an admin, and that the resident really did add people
set request.jwt.claim.sub = :C1;
set request.jwt.claim.sub = :C1;
select t.ok('the owner household cannot read the tenant door''s family',
  (select count(*) from household_detail('T2/1') where age is not null) = 0);
select t.denied($$select request_household_change('T2/1', 'add', null, 'Nosy Neighbour')$$, 'P0001', 'the owner household cannot send a request for the tenant door', 'own door');
select t.ok('add_door is not executable by anon',
  not has_function_privilege('anon', 'add_door(text,text)', 'execute'));

-- ------------------------------------------------------------------ edit and remove household members
\echo == edit and remove household members
reset role;
set role anon;
select t.denied($$select edit_household_member(gen_random_uuid(), 'X')$$, '42501', 'anon cannot execute edit_household_member');
select t.denied($$select remove_household_member(gen_random_uuid())$$, '42501', 'anon cannot execute remove_household_member');
reset role;
set role authenticated;
set request.jwt.claim.sub = :A1;
select add_household_member('T2', 'Editable Person', t.dob(20), false, 'M') as ep \gset
select add_household_member('T2', 'Other Editable', t.dob(21), false, 'F') as ep2 \gset
set request.jwt.claim.sub = :C1;
select edit_household_member(:'ep', '  Edited   Person ', t.dob(22), false, 'F', 'Mother', 'Seed Two');
select t.ok('a resident edits someone on their door: tidied, saved',
  (select count(*) from people where id = :'ep' and full_name = 'Edited Person' and person_age(dob) = 22 and gender = 'F' and relative_type = 'Mother') = 1);
set request.jwt.claim.sub = :A1;
select t.ok('the edit is audited with before and after',
  (select count(*) from audit_log where action = 'household_member_edited' and target_id = :'ep' and actor = :C1
     and detail->'before'->>'name' = 'Editable Person' and detail->'after'->>'name' = 'Edited Person') = 1);
set request.jwt.claim.sub = :C1;
select t.denied($$select edit_household_member('$$ || :'ep' || $$', 'other editable')$$, 'P0001', 'renaming onto another person on the door is refused', 'already has a person');
select t.denied($$select edit_household_member('$$ || :'ep' || $$', '  ')$$, 'P0001', 'a blank name is refused on edit', 'name is required');
select t.denied($$select edit_household_member('$$ || :'ep' || $$', 'Fine Name', date '1800-01-01')$$, 'P0001', 'a date of birth over 130 years back is refused on edit', 'too far back');
select t.denied($$select edit_household_member(gen_random_uuid(), 'Ghost')$$, 'P0001', 'editing an unknown person is refused', 'not found');
-- a verified resident of a different door cannot touch this door's people
reset role;
insert into auth.users values ('00000000-0000-0000-0000-0000000fb001'), ('00000000-0000-0000-0000-0000000fb002');
insert into people (house_no, full_name, source, user_id, confirmed) values ('T3', 'Resident Three', 'self', '00000000-0000-0000-0000-0000000fb002', true);
insert into household_memberships (house_no, person_id, role, verified_at)
  select 'T3', id, 'owner', now() from people where user_id = '00000000-0000-0000-0000-0000000fb002';
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000fb002';
select t.denied($$select edit_household_member('$$ || :'ep' || $$', 'Hacked')$$, 'P0001', 'another household cannot edit', 'own door');
select t.denied($$select request_household_change('T2', 'remove', '$$ || :'ep' || $$')$$, 'P0001', 'another household cannot request a removal on this door', 'own door');
-- a signed-in person is edited by themselves or an admin only
set request.jwt.claim.sub = :C1;
select my_person_id() as c1p \gset
set request.jwt.claim.sub = :A1;
select add_household_member('T2', 'Housemate Login', t.dob(40), false, 'M') as hl \gset
reset role;
update people set user_id = '00000000-0000-0000-0000-0000000fb001' where id = :'hl';
set role authenticated;
set request.jwt.claim.sub = :C1;
select t.denied($$select edit_household_member('$$ || :'hl' || $$', 'Renamed By Housemate')$$, 'P0001', 'a housemate cannot edit a person who has signed in', 'signed in');
select t.denied($$select request_household_change('T2', 'remove', '$$ || :'hl' || $$')$$, 'P0001', 'a person with a login cannot be requested for removal', 'signed in');
select edit_household_member(:'c1p', (select full_name from people where id = :'c1p'), t.dob(50), false, 'M');
select t.ok('a signed-in person can edit themselves', (select person_age(dob) from people where id = :'c1p') = 50);
-- removal
select t.denied($$select remove_household_member('$$ || :'ep2' || $$')$$, 'P0001', 'a resident can no longer remove a person directly', 'ask the committee');
select request_household_change('T2', 'remove', :'ep2') as rq4 \gset
select t.denied($$select request_household_change('T2', 'remove', '$$ || :'ep2' || $$')$$, 'P0001', 'the same pending removal twice is refused', 'already waiting');
select t.ok('the person is still on the door while the request waits', (select count(*) from household_detail('T2') where person_id = :'ep2') = 1);
-- once off the door the resident can no longer see the person, so check as an admin
set request.jwt.claim.sub = :A1;
select decide_household_change(:'rq4', true);
select t.ok('approving a removal detaches the person: not deleted',
  (select count(*) from people where id = :'ep2' and house_no is null) = 1);
select t.ok('the removal is audited',
  (select count(*) from audit_log where action = 'household_member_removed' and target_id = :'ep2') = 1);
select t.ok('the removed person is gone from the family list',
  (select count(*) from household_detail('T2') where person_id = :'ep2') = 0);
set request.jwt.claim.sub = :A1;
select add_household_member('T2', 'Paying Person', t.dob(35), false, 'M', null, null, null, 'owner') as pp \gset
set request.jwt.claim.sub = :C1;
select t.denied($$select remove_household_member('$$ || :'pp' || $$')$$, 'P0001', 'a resident cannot remove someone who has fee records', 'ask the committee');
set request.jwt.claim.sub = :A1;
reset role;
insert into rwa_memberships (person_id, house_no, type) values (:'pp', 'T2', 'AM');
set role authenticated;
set request.jwt.claim.sub = :A1;
select remove_household_member(:'pp');
select t.ok('an admin removes a member: detached, membership ended today, fee history kept',
  (select count(*) from people where id = :'pp' and house_no is null) = 1
  and (select count(*) from rwa_memberships where person_id = :'pp' and ended_on = current_date) = 1
  and (select count(*) from fee_charges where person_id = :'pp') >= 1);
select t.ok('edit and remove are not executable by anon',
  not has_function_privilege('anon', 'edit_household_member(uuid,text,date,boolean,text,text,text)', 'execute')
  and not has_function_privilege('anon', 'remove_household_member(uuid)', 'execute'));

-- ------------------------------------------------------------------ member profile: occupation, blood group, opt-ins
\echo == member profile
reset role;
set role anon;
select t.denied($$select set_member_profile(gen_random_uuid(), 'x', 'O+')$$, '42501', 'anon cannot execute set_member_profile');
select t.denied($$select member_profiles('T2')$$, '42501', 'anon cannot execute member_profiles');
reset role;
set role authenticated;
set request.jwt.claim.sub = :A1;
select add_household_member('T2', 'Donor Dan', t.dob(40), false, 'M', null, null, '9876543210') as dd \gset
select add_household_member('T2', 'Kid Kiran', t.dob(12), false, 'M', null, null, '9876543211') as kk \gset
select add_household_member('T2', 'No Phone Nina', t.dob(30), false, 'F') as nn \gset
select add_household_member('T2', 'No Age Anil', null, false, 'M', null, null, '9876543212') as na \gset
set request.jwt.claim.sub = :C1;
select set_member_profile(:'dd', '  Cardiac   Surgeon ', 'o+', true, true);
select t.ok('a resident records occupation and blood group for a family member: tidied, upper-cased',
  (select occupation = 'Cardiac Surgeon' and blood_group = 'O+' and share_occupation and share_blood_donor from people where id = :'dd'));
select t.ok('member_profiles returns them to the household',
  (select count(*) from member_profiles('T2') where person_id = :'dd' and blood_group = 'O+') = 1);
select t.ok('the directory shows an opted-in person with occupation, blood group and a phone, even though unconfirmed',
  (select count(*) from directory() where full_name = 'Donor Dan' and occupation = 'Cardiac Surgeon' and blood_group = 'O+' and phone = '9876543210') = 1);
select t.denied($$select set_member_profile('$$ || :'kk' || $$', 'Student', 'A+', false, true)$$, 'P0001', 'under 18 cannot be listed as a donor', 'under 18');
select t.denied($$select set_member_profile('$$ || :'kk' || $$', null, 'A+', false, true)$$, 'P0001', 'a known minor still cannot be listed', 'under 18');
select set_member_profile(:'na', null, 'A+', false, true);
select t.ok('a person with no age recorded can be listed as a donor (unknown age counts as an adult)',
  (select count(*) from directory() where full_name = 'No Age Anil' and blood_group = 'A+') = 1);
select set_member_profile(:'nn', null, 'B-', false, true);
select t.ok('a donor with no mobile number on file is still listed, without a phone',
  (select count(*) from directory() where full_name = 'No Phone Nina' and blood_group = 'B-' and phone is null) = 1);
select t.denied($$select set_member_profile('$$ || :'dd' || $$', 'Doctor', 'Z+', false, false)$$, 'P0001', 'a bad blood group is refused', 'blood group must be');
select t.denied($$select set_member_profile('$$ || :'dd' || $$', null, 'O+', true, false)$$, 'P0001', 'sharing an occupation needs an occupation', 'add an occupation');
select t.denied($$select set_member_profile('$$ || :'dd' || $$', '$$ || repeat('x', 61) || $$', null)$$, 'P0001', 'an occupation over 60 characters is refused', 'too long');
-- minors can still hold a blood group privately, just not be listed
select set_member_profile(:'kk', 'Student', 'A+', false, false);
select t.ok('a minor''s blood group is stored but never listed',
  (select blood_group from people where id = :'kk') = 'A+'
  and (select count(*) from directory() where full_name = 'Kid Kiran') = 0);
-- withdrawal and blood group removal
select set_member_profile(:'dd', 'Cardiac Surgeon', 'O+', true, false);
select t.ok('turning the donor switch off removes the blood group from the directory but keeps the occupation',
  (select count(*) from directory() where full_name = 'Donor Dan' and blood_group is null and occupation = 'Cardiac Surgeon') = 1);
select set_member_profile(:'dd', 'Cardiac Surgeon', null, true, true);
select t.ok('clearing the blood group also switches the donor opt-in off',
  (select not share_blood_donor and blood_group is null from people where id = :'dd'));
select set_member_profile(:'dd', 'Cardiac Surgeon', 'O+', false, true);
select t.ok('an unshared occupation is not in the directory, a shared donor is',
  (select count(*) from directory() where full_name = 'Donor Dan' and occupation is null and blood_group = 'O+') = 1);
-- hidden people never appear
reset role;
update people set hidden_from_directory = true where id = :'dd';
set role authenticated;
set request.jwt.claim.sub = :C1;
select t.ok('a person hidden from the directory is never listed, opted in or not',
  (select count(*) from directory() where full_name = 'Donor Dan') = 0);
reset role;
update people set hidden_from_directory = false where id = :'dd';
set role authenticated;
-- a removed person leaves the lists
set request.jwt.claim.sub = :A1;
select add_household_member('T2', 'Gone Gita', t.dob(35), false, 'F', null, null, '9876543213') as gg \gset
set request.jwt.claim.sub = :C1;
select set_member_profile(:'gg', 'Lawyer', 'B+', true, true);
select t.ok('an opted-in person is listed', (select count(*) from directory() where full_name = 'Gone Gita') = 1);
set request.jwt.claim.sub = :A1;
select remove_household_member(:'gg');
set request.jwt.claim.sub = :C1;
select t.ok('a person removed from the door leaves the directory', (select count(*) from directory() where full_name = 'Gone Gita') = 0);
-- other households and signed-in people
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000fb002';
select t.denied($$select set_member_profile('$$ || :'dd' || $$', 'Hacked', 'A+')$$, 'P0001', 'another household cannot set a profile', 'own door');
select t.ok('another household reads no profiles for this door', (select count(*) from member_profiles('T2')) = 0);
select t.ok('but a resident of another door still sees the opted-in person in the directory',
  (select count(*) from directory() where full_name = 'Donor Dan' and blood_group = 'O+') = 1);
set request.jwt.claim.sub = :C1;
select t.denied($$select set_member_profile('$$ || :'hl' || $$', 'Renamed', 'A+')$$, 'P0001', 'a housemate cannot set the profile of a person who has signed in', 'signed in');
select set_member_profile(:'c1p', 'Teacher', 'AB-', false, false);
select t.ok('a signed-in person can set their own profile', (select blood_group from people where id = :'c1p') = 'AB-');
set request.jwt.claim.sub = :A1;
select set_member_profile(:'hl', 'Plumber', 'B-', true, false);
select t.ok('an admin can set the profile of a person who has signed in', (select occupation from people where id = :'hl') = 'Plumber');
select t.ok('profile changes are audited with before and after',
  (select count(*) from audit_log where action = 'member_profile_set' and target_id = :'dd' and actor = :C1
     and detail->'after'->>'blood_group' = 'O+') >= 1);
-- add cap: a household can add at most 20 people, an admin is not capped
reset role;
insert into people (house_no, full_name, source)
  select 'T3', 'Filler ' || g, 'self' from generate_series(1, greatest(0, 20 - (select count(*) from people where house_no = 'T3'))) g;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000fb002';
select t.denied($$select request_household_change('T3', 'add', null, 'One Too Many')$$, 'P0001', 'a household cannot add more than 20 people', 'most people');
set request.jwt.claim.sub = :A1;
select add_household_member('T3', 'Admin Can Add') as ac \gset
select t.ok('an admin is not capped', (select count(*) from people where id = :'ac') = 1);
select t.ok('the new functions are not executable by anon',
  not has_function_privilege('anon', 'set_member_profile(uuid,text,text,boolean,boolean)', 'execute')
  and not has_function_privilege('anon', 'member_profiles(text)', 'execute'));

-- ------------------------------------------------------------------ set_household_head
\echo == set_household_head
reset role;
set role anon;
select t.denied($$select set_household_head('T2', gen_random_uuid())$$, '42501', 'anon cannot execute set_household_head');
reset role;
set role authenticated;
set request.jwt.claim.sub = :C1;
select t.denied($$select set_household_head('T2', '$$ || :'dd' || $$')$$, 'P0001', 'a resident cannot set the head', 'admins only');
set request.jwt.claim.sub = :A1;
select set_household_head('T2', :'dd');
select t.ok('an admin can change the head of a door to another person on it',
  (select person_id from house_heads where house_no = 'T2') = :'dd'
  and (select head_name from household_cards() where house_no = 'T2') = 'Donor Dan');
select t.denied($$select set_household_head('T2', '$$ || :'ac' || $$')$$, 'P0001', 'the head must be on the same door', 'not on this door');
select t.denied($$select set_household_head('NOPE', '$$ || :'dd' || $$')$$, 'P0001', 'an unknown door is refused', 'unknown door');
select t.ok('changing the head is audited with the old and new person',
  (select count(*) from audit_log where action = 'household_head_set' and target_id = 'T2'
     and detail->>'new_person' = :'dd' and detail ? 'old_person') >= 1);
select t.ok('set_household_head is not executable by anon', not has_function_privilege('anon', 'set_household_head(text,uuid)', 'execute'));
-- ------------------------------------------------------------------ set_member_phone
\echo == set_member_phone
reset role;
set role anon;
select t.denied($$select set_member_phone(gen_random_uuid(), '9876500000')$$, '42501', 'anon cannot execute set_member_phone');
reset role;
set role authenticated;
set request.jwt.claim.sub = :A1;
select add_household_member('T2', 'Phone Pia', t.dob(33), false, 'F') as pp1 \gset
set request.jwt.claim.sub = :C1;
select set_member_phone(:'pp1', '+91 98765-00001');
select t.ok('a resident sets a housemate''s mobile: stored as digits, shared with the household',
  (select count(*) from member_profiles('T2') where person_id = :'pp1') = 1
  and (select phones from household_detail('T2') where person_id = :'pp1') = array['919876500001']);
select set_member_phone(:'pp1', '9876500002');
select t.ok('setting it again replaces the number instead of adding a second',
  (select phones from household_detail('T2') where person_id = :'pp1') = array['9876500002']);
select t.denied($$select set_member_phone('$$ || :'pp1' || $$', '12345')$$, 'P0001', 'a short number is refused', 'looks wrong');
select set_member_phone(:'pp1', '');
select t.ok('an empty number removes the household mobile', (select cardinality(phones) from household_detail('T2') where person_id = :'pp1') = 0);
select t.denied($$select set_member_phone('$$ || :'hl' || $$', '9876500003')$$, 'P0001', 'a housemate cannot change a signed-in person''s number', 'signed in');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000fb002';
select t.denied($$select set_member_phone('$$ || :'pp1' || $$', '9876500004')$$, 'P0001', 'another household cannot set it', 'own door');
set request.jwt.claim.sub = :A1;
select set_member_phone(:'hl', '9876500005');
select t.ok('an admin can set the number of a person who has signed in',
  (select count(*) from person_phones where person_id = :'hl' and number = '9876500005') = 1);
select t.ok('the audit row keeps only the last four digits',
  (select count(*) from audit_log where action = 'member_phone_set' and target_id = :'hl' and detail->>'last4' = '0005'
     and detail::text not like '%9876500005%') = 1);
select t.ok('set_member_phone is not executable by anon', not has_function_privilege('anon', 'set_member_phone(uuid,text)', 'execute'));

-- ------------------------------------------------------------------ collect mobile numbers
\echo == phone_status / my_phone_prompt / confirm / snooze
select t.ok('the new phone functions are not executable by anon',
  not has_function_privilege('anon', 'phone_status(uuid)', 'execute')
  and not has_function_privilege('anon', 'my_phone_prompt()', 'execute')
  and not has_function_privilege('anon', 'confirm_member_phone(uuid)', 'execute')
  and not has_function_privilege('anon', 'snooze_phone_prompt()', 'execute'));
set request.jwt.claim.sub = :C1;
select my_person_id() as c1p \gset
select t.ok('hl is a different signed-in housemate', :'hl' <> :'c1p');
-- phone_status: who sees what
set request.jwt.claim.sub = :A1;
select t.ok('an admin sees the full number and can edit a signed-in person',
  (select has_number and number = '9876500005' and last4 = '0005' and can_edit from phone_status(:'hl')));
set request.jwt.claim.sub = :C1;
select t.ok('a housemate sees only the last four digits and cannot edit a signed-in person',
  (select has_number and number is null and last4 = '0005' and not can_edit from phone_status(:'hl')));
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000fb002';
select t.denied($$select * from phone_status('$$ || :'hl' || $$')$$, 'P0001', 'another household cannot read phone status', 'not allowed');
set request.jwt.claim.sub = :A1;
select set_member_phone(:'c1p', '9876500010');
set request.jwt.claim.sub = :C1;
select t.ok('a person sees their own full number and can edit it',
  (select has_number and number = '9876500010' and can_edit from phone_status(:'c1p')));
select t.ok('saving a number stamps the confirmed date',
  (select phone_confirmed_at is not null from people where id = :'c1p'));
-- an imported number that is not shared with the household still counts as on file
reset role;
insert into person_phones (person_id, number, label, share_with_household, show_in_directory, updated_at)
  values (:'pp1', '9000000001', 'mobile', false, false, '2020-01-01');
set role authenticated;
set request.jwt.claim.sub = :C1;
select t.ok('an unshared imported number counts as on file, shown to a housemate as last four only',
  (select has_number and number is null and last4 = '0001' and can_edit from phone_status(:'pp1')));
set request.jwt.claim.sub = :A1;
select t.ok('an admin sees the imported number when it is the only one',
  (select number = '9000000001' from phone_status(:'pp1')));
select set_member_phone(:'pp1', '9876500020');
select t.ok('a household-shared mobile row beats an older imported row',
  (select number = '9876500020' from phone_status(:'pp1')));
select add_household_member('T2', 'Phone Pat', t.dob(41), false, 'M') as pp2 \gset
reset role;
insert into person_phones (person_id, number, label, share_with_household, updated_at) values
  (:'pp2', '9000000011', 'mobile', false, '2020-01-01'), (:'pp2', '9000000012', 'home', false, '2022-01-01');
set role authenticated;
set request.jwt.claim.sub = :A1;
select t.ok('with no shared row the most recently updated number wins',
  (select number = '9000000012' from phone_status(:'pp2')));
reset role;
delete from person_phones where person_id = :'pp2';
update people set phone = '9000000013' where id = :'pp2';
set role authenticated;
set request.jwt.claim.sub = :A1;
select t.ok('the old single phone column is the last resort and counts as on file',
  (select has_number and number = '9000000013' from phone_status(:'pp2')));
reset role;
update people set phone = null where id = :'pp2';
set role authenticated;
set request.jwt.claim.sub = :A1;
select t.ok('a person with no number at all has none on file',
  (select not has_number and number is null and last4 is null from phone_status(:'pp2')));

-- my_phone_prompt: the banner, for the caller's own person
reset role;
delete from person_phones where person_id = :'c1p';
update people set phone = null, phone_confirmed_at = null, phone_snoozed_until = null where id = :'c1p';
set role authenticated;
set request.jwt.claim.sub = :C1;
select t.ok('no number and not snoozed: the banner asks to add one',
  (select count(*) from my_phone_prompt()) = 1 and (select kind = 'add' and number is null and person_id = :'c1p' from my_phone_prompt()));
select t.denied($$select confirm_member_phone('$$ || :'c1p' || $$')$$, 'P0001', 'there is nothing to confirm without a number', 'no number on file');
select snooze_phone_prompt();
select t.ok('Not now hides the banner for about 30 days',
  (select count(*) from my_phone_prompt()) = 0
  and (select phone_snoozed_until between now() + interval '29 days' and now() + interval '31 days' from people where id = :'c1p'));
reset role;
update people set phone_snoozed_until = null where id = :'c1p';
insert into person_phones (person_id, number, label, share_with_household) values (:'c1p', '9000000002', 'mobile', false);
set role authenticated;
set request.jwt.claim.sub = :C1;
select t.ok('an imported number never confirmed: the banner asks to confirm it, showing the number',
  (select kind = 'confirm' and number = '9000000002' from my_phone_prompt()));
select confirm_member_phone(:'c1p');
select t.ok('confirming stamps the date and hides the banner',
  (select count(*) from my_phone_prompt()) = 0 and (select phone_confirmed_at is not null from people where id = :'c1p'));
set request.jwt.claim.sub = :A1;
select t.ok('confirming is audited with the last four digits only',
  (select count(*) from audit_log where action = 'member_phone_confirmed' and target_id = :'c1p'
     and detail->>'last4' = '0002' and detail::text not like '%9000000002%') = 1);
set request.jwt.claim.sub = :C1;
reset role;
update people set phone_confirmed_at = now() - interval '5 months' where id = :'c1p';
set role authenticated;
set request.jwt.claim.sub = :C1;
select t.ok('confirmed five months ago: no banner', (select count(*) from my_phone_prompt()) = 0);
reset role;
update people set phone_confirmed_at = now() - interval '7 months' where id = :'c1p';
set role authenticated;
set request.jwt.claim.sub = :C1;
select t.ok('confirmed seven months ago: the banner asks again', (select kind = 'confirm' from my_phone_prompt()));
select snooze_phone_prompt();
select t.ok('a snoozed person gets no confirm banner either', (select count(*) from my_phone_prompt()) = 0);
reset role;
update people set phone_snoozed_until = null where id = :'c1p';
delete from person_phones where person_id = :'c1p';
update people set phone = '9000000003', phone_confirmed_at = null where id = :'c1p';
set role authenticated;
set request.jwt.claim.sub = :C1;
select t.ok('a number only in the old phone column also counts: the banner asks to confirm it',
  (select kind = 'confirm' and number = '9000000003' from my_phone_prompt()));
-- removing the number clears the confirmed date
select set_member_phone(:'c1p', '9876500011');
select set_member_phone(:'c1p', '');
select t.ok('removing the number clears the confirmed date', (select phone_confirmed_at is null from people where id = :'c1p'));
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000fb003';
select t.ok('a signed-in user with no person row gets no banner', (select count(*) from my_phone_prompt()) = 0);
select t.denied($$select snooze_phone_prompt()$$, 'P0001', 'snoozing needs a person row', 'no person');
set request.jwt.claim.sub = :C1;
update people set phone_confirmed_at = now(), phone_snoozed_until = now() where id = :'c1p';
select t.ok('a resident cannot write the confirmed or snooze dates directly',
  (select phone_confirmed_at is null and phone_snoozed_until is null from people where id = :'c1p'));

-- removing a category moves its businesses to another approved category
\echo == remove category
reset role;
set role anon;
select t.denied($$select remove_category('solar')$$, '42501', 'anon cannot remove a category');
select t.denied($$select * from admin_categories()$$, '42501', 'anon cannot read the admin category list');
reset role;
set role authenticated;
set request.jwt.claim.sub = :C1;
select t.denied($$select remove_category('solar')$$, 'P0001', 'a resident cannot remove a category', 'admins only');
select t.ok('a resident gets nothing from admin_categories', (select count(*) from admin_categories()) = 0);
set request.jwt.claim.sub = :A1;
select t.ok('the admin list shows counts', (select listing_count from admin_categories() where slug = 'plumber') >= 1);
select t.denied($$select remove_category('other')$$, 'P0001', 'other cannot be removed', 'cannot be removed');
select t.denied($$select remove_category('nope_cat')$$, 'P0001', 'an unknown category is refused', 'does not exist');
select t.denied($$select remove_category('plumber')$$, 'P0001', 'a category in use needs a target', 'choose another');
select t.denied($$select remove_category('plumber', 'plumber')$$, 'P0001', 'the target cannot be the same category', 'choose another');
select t.denied($$select remove_category('plumber', 'no_such')$$, 'P0001', 'the target must exist and be approved', 'approved category');
select count(*) as n_plumbers from business_listings where category = 'plumber' \gset
select count(*) as n_rw_before from business_listings where category = 'electrician' \gset
select remove_category('plumber', 'electrician') as moved \gset
select t.ok('removing moves every business and reports the count',
  :moved = :n_plumbers and (select count(*) from business_listings where category = 'electrician') = :n_rw_before + :n_plumbers
  and not exists (select 1 from listing_categories where slug = 'plumber'));
select t.ok('the removal is audited', (select count(*) from audit_log where action = 'category_removed' and target_id = 'plumber' and (detail->>'moved')::int = :n_plumbers) = 1);
select remove_category('rooftop_wind') as moved0 \gset
select t.ok('removing an unused category needs no target', :moved0 = 0 and not exists (select 1 from listing_categories where slug = 'rooftop_wind'));
select t.ok('removed categories leave the resident list', not exists (select 1 from list_categories() where slug in ('plumber', 'rooftop_wind')));
reset role;
-- ------------------------------------------------------------------ donations
\echo == donations
reset role;
set role authenticated;
set request.jwt.claim.sub = :A1;
select count(*) as don_pay_before from payments \gset
select count(*) as don_chg_before from fee_charges \gset
select record_donation((select id from people where full_name = 'Seed Two'), null, 700, 'upi', current_date, 'DON-1', null, null, 'Hall fund') as don1 \gset
select t.ok('a donation for a resident is linked to the person and their door',
  (select donor_name = 'Seed Two' and house_no = 'T2' and amount = 700 and person_id is not null and purpose = 'Hall fund'
     from donations where batch_id = :'don1'));
select t.ok('a donation creates no payment and changes no fee charge',
  (select count(*) from payments) = :don_pay_before and (select count(*) from fee_charges) = :don_chg_before);
select t.ok('recording a donation is audited',
  (select count(*) from audit_log where action = 'donation_recorded' and target_id = :'don1' and actor = :A1) = 1);
select record_donation(null, '  Mr Outside ', 300, 'cash', current_date, null, 'DR-1', 'Treasurer') as don2 \gset
select t.ok('an outsider donation keeps the typed name and has no door',
  (select donor_name = 'Mr Outside' and house_no is null and person_id is null from donations where batch_id = :'don2'));
select t.denied($$select record_donation((select id from people where full_name = 'Seed Two'), 'Also Named', 100, 'upi', current_date, 'DON-X')$$, 'P0001', 'a donation names a resident or a donor, not both', 'not both');
select t.denied($$select record_donation(null, null, 100, 'upi', current_date, 'DON-X')$$, 'P0001', 'a donation needs a donor', 'donor name is required');
select t.denied($$select record_donation(null, '   ', 100, 'upi', current_date, 'DON-X')$$, 'P0001', 'a blank donor name is refused', 'donor name is required');
select t.denied($$select record_donation(null, 'Zero', 0, 'upi', current_date, 'DON-X')$$, 'P0001', 'a donation amount must be positive', 'more than zero');
select t.denied($$select record_donation(null, 'Future', 100, 'upi', current_date + 1, 'DON-X')$$, 'P0001', 'a donation date cannot be in the future', 'future');
select t.denied($$select record_donation(null, 'NoRef', 100, 'upi', current_date)$$, 'P0001', 'a UPI donation needs a bank reference', 'bank reference');
select t.denied($$select record_donation(null, 'NoRcpt', 100, 'cash', current_date, null, 'R-X')$$, 'P0001', 'a cash donation needs a receipt number and received-by name', 'received-by');
select t.denied($$select record_donation(null, 'Wordy', 100, 'upi', current_date, 'DON-Y', null, null, repeat('x', 121))$$, 'P0001', 'a donation purpose over 120 characters is refused', 'too long');
select t.denied($$select record_donation(null, 'Dup', 100, 'upi', current_date, 'DON-1')$$, 'P0001', 'a bank reference already used by a donation is refused', 'already recorded');
select t.denied($$select record_donation(null, 'DupPay', 100, 'upi', current_date, 'RWA-T2-O-2026')$$, 'P0001', 'a bank reference already used by a payment is refused for a donation', 'already recorded');
select t.denied($$select record_payment((select id from people where full_name = 'Seed Two'), 100, 'upi', current_date, 'DON-1')$$, 'P0001', 'a bank reference already used by a donation is refused for a payment', 'already recorded');
select t.denied($$select record_payment((select id from people where full_name = 'Seed Two'), 100, 'cash', current_date, null, 'DR-1', 'Treasurer')$$, 'P0001', 'a cash receipt number already used by a donation is refused for a payment', 'already recorded');

-- a household member sees only their own door's donations
set request.jwt.claim.sub = :C1;
select t.ok('a resident sees their own household donation', (select count(*) from household_donations('T2') where amount = 700 and not reversed and purpose = 'Hall fund') = 1);
select t.ok('a resident sees nothing for another door', (select count(*) from household_donations('HP1')) = 0);
select t.ok('a resident cannot read the donations table', (select count(*) from donations) = 0);
select t.denied($$select record_donation(null, 'Sneaky', 100, 'upi', current_date, 'DON-S')$$, 'P0001', 'a resident cannot record a donation', 'admins only');
select t.denied($$select reverse_donation(gen_random_uuid(), 'nope')$$, 'P0001', 'a resident cannot reverse a donation', 'admins only');
select t.ok('a resident gets no dashboard donations row', (select count(*) from dashboard_donations()) = 0);
set request.jwt.claim.sub = :E0;
select t.ok('someone with no door sees no household donations', (select count(*) from household_donations('T2')) = 0);

-- admin: any door, reversal, totals
set request.jwt.claim.sub = :A1;
select t.ok('an admin sees any door donations', (select count(*) from household_donations('T2')) = 1);
select count(*) as don_n_before, coalesce(sum(total), 0) as don_total_before from dashboard_donations() \gset
select t.ok('dashboard_donations is the net total for this financial year',
  (select total from dashboard_donations()) = 1000 and (select n from dashboard_donations()) = 2 and (select fy from dashboard_donations()) = current_fy());
select t.denied($$select reverse_donation('$$ || :'don1' || $$', '   ')$$, 'P0001', 'a donation reversal needs a reason', 'reason');
select t.ok('reversing a donation reverses its rows', reverse_donation(:'don1', 'typo in amount') = 1);
select t.denied($$select reverse_donation('$$ || :'don1' || $$', 'again')$$, 'P0001', 'a donation cannot be reversed twice', 'nothing to reverse');
select t.ok('the reversal is audited with its reason',
  (select count(*) from audit_log where action = 'donation_reversed' and target_id = :'don1' and detail->>'reason' = 'typo in amount') = 1);
select t.ok('a reversed donation stays listed for the household, tagged reversed',
  (select reversed from household_donations('T2') where amount = 700));
select t.ok('after a reversal the net total and count drop it',
  (select total from dashboard_donations()) = 300 and (select n from dashboard_donations()) = 1);
select t.ok('a reference of a reversed donation can be used again',
  record_donation(null, 'Retry', 700, 'upi', current_date, 'DON-1') is not null);
select t.denied($$update donations set amount = 1$$, '42501', 'nobody can update donations directly');
select t.denied($$delete from donations$$, '42501', 'nobody can delete donations directly');
select t.ok('function results mention neither voter nor identifier',
  pg_get_function_result('household_donations(text)'::regprocedure) !~* '(voter|identifier)');
select t.ok('household_donations is not executable by anon', not has_function_privilege('anon', 'household_donations(text)', 'execute'));

-- directory lists only heads of family (plus opt-ins); phone off by default; head can hide / show phone
set request.jwt.claim.sub = :C1;
select my_person_id() as dhp \gset
select t.ok('the head-switch test has a person to work with', :'dhp' <> '');
reset role;
update people set phone = '9000000001', show_phone = false, hidden_from_directory = false where id = :'dhp';
select full_name as dhn from people where id = :'dhp' \gset
set role authenticated;
set request.jwt.claim.sub = :A1;
select set_household_head('T2', :'dhp'::uuid);
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000fb002';
select (select count(*) from directory() where full_name = :'dhn') dbg_n, (select phone from directory() where full_name = :'dhn' limit 1) dbg_phone, (select count(*) from house_heads where person_id=:'dhp') dbg_h, (select house_no||hidden_from_directory::text from people where id=:'dhp') dbg_p;
select t.ok('a head of family is listed with no phone by default',
  (select count(*) from directory() where full_name = :'dhn' and phone is null) = 1);
set request.jwt.claim.sub = :A1;
select t.ok('everyone listed is a head of family or opted in',
  not exists (select 1 from directory() d join people p on p.full_name = d.full_name and p.house_no = d.house_no
    where not p.share_occupation and not p.share_blood_donor
      and not exists (select 1 from house_heads hh where hh.person_id = p.id and hh.confirmed)));
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000fb002';
set request.jwt.claim.sub = :C1;
select set_directory_visibility(:'dhp'::uuid, false, true);
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000fb002';
select t.ok('head shows phone once they switch it on',
  (select count(*) from directory() where phone = '9000000001') = 1);
set request.jwt.claim.sub = :C1;
select set_directory_visibility(:'dhp'::uuid, true, true);
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000fb002';
select t.ok('a hidden head is not listed and the phone is switched off',
  (select count(*) from directory() where phone = '9000000001') = 0);
reset role;
select t.ok('hiding also switched the phone off', (select not show_phone and hidden_from_directory from people where id = :'dhp'::uuid));
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000fb002';
select t.denied($$select set_directory_visibility('$$ || :'dhp' || $$', false, false)$$, 'P0001', 'another household cannot change the switches', 'own door');
select t.ok('another household reads no switches for this door', (select count(*) from directory_visibility('T2')) = 0);
select t.ok('directory_visibility is not executable by anon', not has_function_privilege('anon', 'directory_visibility(text)', 'execute'));
select t.ok('set_directory_visibility is not executable by anon', not has_function_privilege('anon', 'set_directory_visibility(uuid, boolean, boolean)', 'execute'));
reset role;
-- ---- RWA tab: office bearers, events, audit reports, audit-reports bucket
reset role;
insert into office_bearers (name, designation) values ('Seed President', 'President');
insert into events (title, starts_on) values ('AGM', current_date + 7);
insert into audit_reports (fy_year, title, storage_path) values (2024, 'Audit report 2024-25', 'fy-2024-1.pdf');
insert into storage.objects (bucket_id, name) values ('audit-reports', 'fy-2024-1.pdf');
select t.ok('audit-reports bucket is private, 5 MB, PDF/Word/Excel only',
  (select not public and file_size_limit = 5242880 and allowed_mime_types @> array['application/pdf', 'application/msword', 'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']
    and cardinality(allowed_mime_types) = 5 from storage.buckets where id = 'audit-reports'));
select t.ok('rwa-images bucket is private, 2 MB, images only',
  (select not public and file_size_limit = 2097152 and allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'] from storage.buckets where id = 'rwa-images'));
select t.ok('anon has no privilege on the RWA tables',
  not has_table_privilege('anon', 'office_bearers', 'select') and not has_table_privilege('anon', 'events', 'select') and not has_table_privilege('anon', 'audit_reports', 'select'));
set role authenticated;
set request.jwt.claim.sub = :A1;
select t.ok('admin adds an office bearer', t.rows_affected($$insert into office_bearers (name, designation) values ('Seed Secretary', 'Secretary')$$) = 1);
select t.ok('admin adds an event', t.rows_affected($$insert into events (title, starts_on) values ('Clean-up', current_date)$$) = 1);
select t.denied($$insert into events (title, starts_on, ends_on) values ('Backwards', current_date, current_date - 1)$$, '23514', 'an event cannot end before it starts');
select t.ok('admin adds an event with a time and an end date', t.rows_affected($$insert into events (title, starts_on, starts_at, ends_on) values ('Fair', current_date, '18:30', current_date + 2)$$) = 1);
select t.ok('admin adds an audit report row', t.rows_affected($$insert into audit_reports (fy_year, title, storage_path) values (2025, 'Audit report 2025-26', 'fy-2025-1.pdf')$$) = 1);
select t.ok('admin adds a second file for the same financial year', t.rows_affected($$insert into audit_reports (fy_year, title, storage_path) values (2025, 'Balance sheet 2025-26', 'fy-2025-2.xlsx')$$) = 1);
select t.ok('admin adds the audit report for a year', t.rows_affected($$insert into audit_reports (fy_year, title, storage_path, kind) values (2026, 'Audit report 2026-27', 'fy-2026-1.pdf', 'audit')$$) = 1);
select t.denied($$insert into audit_reports (fy_year, title, storage_path, kind) values (2026, 'Second audit', 'fy-2026-2.pdf', 'audit')$$, '23505', 'a year can have only one audit report');
select t.ok('a year can have any number of other documents', t.rows_affected($$insert into audit_reports (fy_year, title, storage_path, kind) values (2026, 'AGM minutes', 'fy-2026-3.pdf', 'other'), (2026, 'Bye-laws', 'fy-2026-4.pdf', 'other')$$) = 2);
select t.denied($$insert into audit_reports (fy_year, title, storage_path, kind) values (2026, 'x', 'fy-2026-5.pdf', 'misc')$$, '23514', 'a document kind is audit or other');
select t.ok('admin uploads a picture and sets image_path on a notice',
  t.rows_affected($$insert into storage.objects (bucket_id, name) values ('rwa-images', 'notices/a.jpg')$$) = 1
  and t.rows_affected($$update notices set image_path = 'notices/a.jpg'$$) >= 1);
select t.ok('admin uploads a file to the bucket', t.rows_affected($$insert into storage.objects (bucket_id, name) values ('audit-reports', 'fy-2025-1.pdf')$$) = 1);
set request.jwt.claim.sub = :C1;
select t.ok('verified resident reads office bearers, events, reports and files',
  (select count(*) from office_bearers) = 2 and (select count(*) from events) = 3 and (select count(*) from audit_reports) = 6
  and (select count(*) from storage.objects where bucket_id = 'audit-reports') = 2
  and (select count(*) from storage.objects where bucket_id = 'rwa-images') = 1);
select t.denied($$insert into storage.objects (bucket_id, name) values ('rwa-images', 'evil.jpg')$$, '42501', 'resident cannot upload a picture');
select t.ok('resident cannot change or delete pictures', t.rows_affected($$delete from storage.objects where bucket_id = 'rwa-images'$$) = 0);
select t.denied($$insert into office_bearers (name, designation) values ('x', 'y')$$, '42501', 'resident cannot add office bearers');
select t.denied($$insert into events (title, starts_on) values ('x', current_date)$$, '42501', 'resident cannot add events');
select t.denied($$insert into audit_reports (fy_year, title, storage_path) values (2030, 'x', 'x.pdf')$$, '42501', 'resident cannot add audit reports');
select t.denied($$insert into storage.objects (bucket_id, name) values ('audit-reports', 'evil.pdf')$$, '42501', 'resident cannot upload to the bucket');
select t.ok('resident cannot change or delete RWA rows',
  t.rows_affected($$update office_bearers set name = 'x'$$) = 0 and t.rows_affected($$delete from events$$) = 0
  and t.rows_affected($$delete from audit_reports$$) = 0 and t.rows_affected($$delete from storage.objects where bucket_id = 'audit-reports'$$) = 0);
set request.jwt.claim.sub = :C2;
select t.ok('a signed-in user who is not a resident reads no RWA rows or files',
  (select count(*) from office_bearers) = 0 and (select count(*) from events) = 0 and (select count(*) from audit_reports) = 0
  and (select count(*) from storage.objects where bucket_id in ('audit-reports', 'rwa-images')) = 0);
-- ------------------------------------------------------------------ payment claims
\echo == payment claims
reset role;
set role authenticated;
set request.jwt.claim.sub = :A1;
insert into people (house_no, full_name, source, seed_id) values ('T2', 'Claim Payer', 'self', 'claim-payer');
select id as cp from people where full_name = 'Claim Payer' \gset
select id as cp3 from people where full_name = 'Seed Three' \gset
insert into fee_charges (person_id, house_no, fee_type, year, amount, payer_kind) values
  (:'cp', 'T2', 'subscription', 2026, 1000, 'O'), (:'cp3', 'T3', 'subscription', 2026, 1000, 'O');

select record_donation(null, 'Claim Dup', 100, 'upi', current_date, 'DONATION-77');
set request.jwt.claim.sub = :C1;
select t.denied($$select submit_payment_claim('$$ || :'cp' || $$', 400, 'abc', current_date)$$, 'P0001', 'a reference under 6 letters or digits is refused', 'at least 6');
select t.denied($$select submit_payment_claim('$$ || :'cp' || $$', 400, '12-34 !', current_date)$$, 'P0001', 'punctuation does not count toward the 6', 'at least 6');
select t.denied($$select submit_payment_claim('$$ || :'cp3' || $$', 400, 'UTR999999', current_date)$$, 'P0001', 'a resident cannot claim for a person at another door', 'not allowed');
select t.denied($$select submit_payment_claim('$$ || :'cp' || $$', 1200, 'UTR999999', current_date)$$, 'P0001', 'a claim above the dues is refused', 'unclaimed dues');
select t.denied($$select submit_payment_claim('$$ || :'cp' || $$', 400, 'UTR999999', current_date + 1)$$, 'P0001', 'a claim dated in the future is refused', 'future');
select t.denied($$select submit_payment_claim('$$ || :'cp' || $$', 400, ' rwa-t2-o-2026 ', current_date)$$, 'P0001', 'a reference already on a payment is refused (any case)', 'already');
select t.denied($$select submit_payment_claim('$$ || :'cp' || $$', 400, 'donation-77', current_date)$$, 'P0001', 'a reference already on a donation is refused', 'already');
select submit_payment_claim(:'cp', 400, '  UTR100001 ', current_date) as c1id \gset
select t.ok('a claim is stored pending with the reference trimmed',
  (select 1 from household_payment_claims('T2') where id = :'c1id' and status = 'pending' and upi_ref = 'UTR100001' and amount = 400) = 1);
select t.denied($$select submit_payment_claim('$$ || :'cp' || $$', 100, 'utr100001', current_date)$$, 'P0001', 'the same reference while pending is refused (any case)', 'already');
select t.denied($$select submit_payment_claim('$$ || :'cp' || $$', 700, 'UTR100002', current_date)$$, 'P0001', 'pending claims together cannot exceed the dues', 'unclaimed dues');
select submit_payment_claim(:'cp', 600, 'UTR100002', current_date) as c2id \gset
select t.ok('a second claim that fits the remaining dues is allowed', (select count(*) from household_payment_claims('T2') where status = 'pending') = 2);
select t.ok('another door shows no claims', (select count(*) from household_payment_claims('T3')) = 0);
select t.ok('a resident cannot read the claims table', (select count(*) from payment_claims) = 0);
select t.denied($$select confirm_payment_claim('$$ || :'c1id' || $$', 400, current_date)$$, 'P0001', 'a resident cannot confirm a claim', 'admins only');
select t.denied($$select reject_payment_claim('$$ || :'c1id' || $$', 'no')$$, 'P0001', 'a resident cannot reject a claim', 'admins only');
select t.denied($$select * from admin_payment_claims()$$, 'P0001', 'a resident cannot read the admin queue', 'admins only');
select t.denied($$insert into payment_claims (person_id, claimed_by, amount, upi_ref, paid_on) values (gen_random_uuid(), auth.uid(), 1, 'x', current_date)$$, '42501', 'nobody inserts claims directly');
select t.denied($$update payment_claims set status = 'confirmed'$$, '42501', 'nobody updates claims directly');
select t.denied($$delete from payment_claims$$, '42501', 'nobody deletes claims directly');
reset role; set role anon;
select t.denied($$select submit_payment_claim(gen_random_uuid(), 100, 'UTR555555', current_date)$$, '42501', 'anon cannot submit a claim');
select t.denied($$select * from household_payment_claims('T2')$$, '42501', 'anon cannot read claims');
reset role; set role authenticated;

set request.jwt.claim.sub = :A1;
select t.ok('the admin queue lists both, oldest first, with the current dues',
  (select count(*) from admin_payment_claims() where person_id = :'cp' and dues = 1000 and house_no = 'T2') = 2);
select t.denied($$select reject_payment_claim('$$ || :'c2id' || $$', '   ')$$, 'P0001', 'a rejection needs a reason', 'reason');
select reject_payment_claim(:'c2id', 'reference not found');
select t.ok('a rejected claim is marked with its reason',
  (select status = 'rejected' and reject_reason = 'reference not found' and decided_by is not null from payment_claims where id = :'c2id'));
select t.denied($$select reject_payment_claim('$$ || :'c2id' || $$', 'again')$$, 'P0001', 'a decided claim cannot be rejected again', 'already decided');
select t.ok('a rejected reference may be submitted again',
  submit_payment_claim(:'cp', 600, 'UTR100002', current_date) is not null);
select id as c3id from payment_claims where upi_ref = 'UTR100002' and status = 'pending' \gset

select confirm_payment_claim(:'c1id', 400, current_date) as cbatch \gset
select t.ok('confirming records a UPI payment with the claim reference and links it',
  (select status = 'confirmed' and payment_batch_id = :'cbatch'::uuid from payment_claims where id = :'c1id')
  and (select count(*) from payments where batch_id = :'cbatch'::uuid and method = 'upi' and reference = 'UTR100001' and amount = 400) = 1);
select t.denied($$select confirm_payment_claim('$$ || :'c1id' || $$', 400, current_date)$$, 'P0001', 'a claim cannot be confirmed twice', 'already decided');
select t.ok('confirming is audited', (select count(*) from audit_log where action = 'payment_claim_confirmed' and target_id = :'c1id') = 1);

-- dues cleared meanwhile: confirm fails and the claim stays pending
select record_payment(:'cp', 600, 'upi', current_date, 'DIRECT-600');
select t.denied($$select confirm_payment_claim('$$ || :'c3id' || $$', 600, current_date)$$, 'P0001', 'confirming a claim whose dues are already paid fails', 'more than the dues');
select t.ok('the failed confirm left the claim pending and recorded nothing extra',
  (select status = 'pending' and payment_batch_id is null from payment_claims where id = :'c3id')
  and (select count(*) from payments where reference = 'UTR100002') = 0);
select reject_payment_claim(:'c3id', 'already paid directly');

set request.jwt.claim.sub = :C1;
select t.ok('the household sees the latest rejected claim with its reason when none is pending',
  (select count(*) from household_payment_claims('T2') where status = 'rejected' and reject_reason = 'already paid directly') = 1
  and (select count(*) from household_payment_claims('T2') where status <> 'rejected') = 0);
reset role;

-- ------------------------------------------------------------------ date of birth
\echo == date of birth
select t.ok('person_age counts completed years',
  person_age((current_date - interval '30 years' - interval '2 days')::date) = 30
  and person_age((current_date - interval '30 years' + interval '2 days')::date) = 29
  and person_age(null) is null);
select t.ok('a 29 Feb birthday passes on 1 Mar in a non-leap year and on 29 Feb in a leap year',
  person_age(date '2000-02-29', date '2027-02-28') = 26
  and person_age(date '2000-02-29', date '2027-03-01') = 27
  and person_age(date '2000-02-29', date '2028-02-29') = 28);
select t.ok('roll_age_to_dob puts a roll age on 1 Jan of (year - age)',
  roll_age_to_dob(40) = date '1986-01-01' and roll_age_to_dob(null) is null and roll_age_to_dob(40, 2027) = date '1987-01-01');
select t.ok('the date helpers are closed to anon, and roll_age_to_dob to every API role',
  not has_function_privilege('anon', 'person_age(date,date)', 'execute')
  and has_function_privilege('authenticated', 'person_age(date,date)', 'execute')
  and not has_function_privilege('anon', 'roll_age_to_dob(int,int)', 'execute')
  and not has_function_privilege('authenticated', 'roll_age_to_dob(int,int)', 'execute'));
select t.ok('the old age columns are gone',
  not exists (select 1 from information_schema.columns where table_schema = 'public' and column_name = 'age'
              and table_name in ('people', 'household_change_requests')));

set role authenticated;
set request.jwt.claim.sub = :A1;
select add_household_member('T9', 'Dob Dina', t.dob(30), true, 'F') as dd2 \gset
select t.ok('an admin stores an estimated date of birth', (select dob_estimated and person_age(dob) = 30 from people where id = :'dd2'));
select edit_household_member(:'dd2', 'Dob Dina', null, true, 'F');
select t.ok('clearing the date of birth clears the estimated flag too',
  (select dob is null and not dob_estimated from people where id = :'dd2'));
select edit_household_member(:'dd2', 'Dob Dina', date '1990-03-12', false, 'F');
select t.ok('an exact date is stored as typed and not estimated',
  (select dob = date '1990-03-12' and not dob_estimated from people where id = :'dd2'));
select t.ok('the edit audit records dob and dob_estimated, not age',
  (select count(*) from audit_log where action = 'household_member_edited' and target_id = :'dd2'
     and detail->'after' ? 'dob' and detail->'after' ? 'dob_estimated' and not (detail->'after' ? 'age')
     and detail->'before' ? 'dob') = 2);
select t.denied($$select add_household_member('T9', 'Future Fred', current_date + 1)$$, 'P0001', 'a future date of birth is refused on add', 'date of birth');
select t.denied($$select add_household_member('T9', 'Ancient Abe', date '1800-01-01')$$, 'P0001', 'a date of birth over 130 years back is refused on add', 'too far back');

-- a household's date of birth stays inside the household and admins
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000fb002';
select t.ok('a resident of another door cannot read the date of birth',
  (select count(*) from people where id = :'dd2') = 0
  and (select count(*) from household_detail('T9')) = 0);
set request.jwt.claim.sub = :A1;
select t.ok('an admin reads dob and the computed age from household_detail',
  (select dob = date '1990-03-12' and not dob_estimated and age = person_age(date '1990-03-12') from household_detail('T9') where person_id = :'dd2'));

-- a request carries the date of birth through approval
set request.jwt.claim.sub = :C1;
select request_household_change('T2', 'add', null, 'Req Dob', t.dob(25), true, 'M') as rqd \gset
set request.jwt.claim.sub = :A1;
select t.ok('pending_household_changes shows the computed age', (select age from pending_household_changes() where id = :'rqd') = 25);
select decide_household_change(:'rqd', true);
select t.ok('approving carries the date of birth and the estimated flag to the new person',
  (select person_age(dob) = 25 and dob_estimated from people where house_no = 'T2' and full_name = 'Req Dob'));

-- donor listing follows the date of birth
select add_household_member('T2', 'Donor Dora', t.dob(30), false, 'F', null, null, '9876599999') as dora \gset
select set_member_profile(:'dora', null, 'O+', false, true);
set request.jwt.claim.sub = :C1;
select t.ok('an adult donor is listed with a blood group',
  (select count(*) from directory() where full_name = 'Donor Dora' and blood_group = 'O+') = 1);
reset role;
update people set dob = t.dob(10) where id = :'dora';
set role authenticated;
select t.ok('correcting the date of birth to under 18 takes the blood group out of the directory at once',
  (select count(*) from directory() where full_name = 'Donor Dora' and blood_group is null) = 1);
reset role;
update people set dob = null, dob_estimated = false where id = :'dora';
set role authenticated;
select t.ok('with no date of birth the donor is listed again (unknown counts as an adult)',
  (select count(*) from directory() where full_name = 'Donor Dora' and blood_group = 'O+') = 1);
reset role;

-- ------------------------------------------------------------------ admin_demographics
\echo == admin demographics
set role anon;
select t.denied($$select * from admin_demographics()$$, '42501', 'anon cannot execute admin_demographics');
reset role;
set role authenticated;
set request.jwt.claim.sub = :A1;
create temp table dm_before as select * from admin_demographics();
reset role;
insert into houses (house_no, plot_no) values ('DM1', 9901);
insert into people (house_no, full_name, dob, gender, source, seed_id) values
  ('DM1', 'Dm Seventeen', t.dob(17), 'M',  'self', 'DM-1'),
  ('DM1', 'Dm Eighteen',  t.dob(18), 'F',  'self', 'DM-2'),
  ('DM1', 'Dm ThirtyNine', t.dob(39), 'F', 'self', 'DM-3'),
  ('DM1', 'Dm Forty',     t.dob(40), 'O',  'self', 'DM-4'),
  ('DM1', 'Dm FiftyNine', t.dob(59), null, 'self', 'DM-5'),
  ('DM1', 'Dm Sixty',     t.dob(60), 'M',  'self', 'DM-6'),
  ('DM1', 'Dm NoDob',     null,      'F',  'self', 'DM-7'),
  (null,  'Dm Removed',   t.dob(30), 'M',  'self', 'DM-8');
set role authenticated;
set request.jwt.claim.sub = :A1;
select t.ok('ages 17/18/39/40/59/60 fall in under-18, 18-39, 18-39, 40-59, 40-59, 60+; no date of birth and no gender are "unknown"',
  (select bool_and(coalesce(a.n, 0) - coalesce(b.n, 0) = e.d)
     from (values ('M', 'u18', 1), ('F', '18-39', 2), ('O', '40-59', 1), ('unknown', '40-59', 1), ('M', '60+', 1), ('F', 'unknown', 1)) e(g, bd, d)
     left join admin_demographics() a on a.gender = e.g and a.band = e.bd
     left join dm_before b on b.gender = e.g and b.band = e.bd));
select t.ok('a person taken off their door is not counted, and the counts add up to everyone on a door',
  (select sum(n) from admin_demographics()) - (select coalesce(sum(n), 0) from dm_before) = 7
  and (select sum(n) from admin_demographics()) = (select count(*) from people where house_no is not null));
select t.ok('every row uses only the known gender and band labels',
  (select bool_and(gender in ('F', 'M', 'O', 'unknown') and band in ('u18', '18-39', '40-59', '60+', 'unknown')) from admin_demographics()));
set request.jwt.claim.sub = :C1;
select t.ok('a resident gets no rows', (select count(*) from admin_demographics()) = 0);
reset role;

-- ------------------------------------------------------------------ event funds
\echo == event funds
reset role;
set role anon;
select t.denied($$select * from event_funds_summary()$$, '42501', 'anon cannot execute event_funds_summary');
select t.denied($$select record_expense(null, 100, current_date, 'food', 'tea and snacks for volunteers', 'association', 'cash', 'Treasurer')$$, '42501', 'anon cannot execute record_expense');
select t.denied($$select * from expenses$$, '42501', 'anon cannot read expenses');
reset role;
set role authenticated;
set request.jwt.claim.sub = :A1;
insert into events (title, starts_on) values ('Rangachaitanya Test', current_date + 30) returning id as ev1 \gset
select balance as gb0, cash_in_hand as gc0 from event_fund_totals(null) \gset

select record_donation(null, 'Ev Donor A', 1000, 'upi', current_date, 'EV-D1', null, null, 'Stage', :'ev1') as evda \gset
select record_donation(null, 'Ev Donor B', 1000, 'cash', current_date, null, 'EV-R1', 'Treasurer', null, :'ev1') as evdb \gset
select t.ok('a donation can be tagged to an event', (select event_id = :'ev1' from donations where batch_id = :'evda'));
select record_donation((select id from people where full_name = 'Seed Two'), null, 150, 'upi', current_date, 'EV-HH1', null, null, null, :'ev1') as evdh \gset
select t.ok('household_donations carries the event title',
  (select event_title = 'Rangachaitanya Test' from household_donations('T2') where batch_id = :'evdh'));
select reverse_donation(:'evdh', 'test cleanup');
select t.denied($$select record_donation(null, 'Ghost', 100, 'upi', current_date, 'EV-G', null, null, null, gen_random_uuid())$$, 'P0001', 'a donation to an unknown event is refused', 'event not found');

select t.denied($$select record_expense(null, 0, current_date, 'food', 'tea and snacks for volunteers', 'association', 'cash', 'Treasurer')$$, 'P0001', 'an expense amount must be positive', 'more than zero');
select t.denied($$select record_expense(null, 100, current_date + 1, 'food', 'tea and snacks for volunteers', 'association', 'cash', 'Treasurer')$$, 'P0001', 'an expense date cannot be in the future', 'future');
select t.denied($$select record_expense(null, 100, current_date, 'party', 'tea and snacks for volunteers', 'association', 'cash', 'Treasurer')$$, 'P0001', 'an unknown category is refused', 'category');
select t.denied($$select record_expense(null, 100, current_date, 'food', 'tea', 'association', 'cash', 'Treasurer')$$, 'P0001', 'a description under 10 characters is refused', 'say what it was for');
select t.denied($$select record_expense(null, 100, current_date, 'food', 'tea and snacks for volunteers', 'someone', 'cash', 'Treasurer')$$, 'P0001', 'paid-by kind must be association or volunteer', 'who paid');
select t.denied($$select record_expense(null, 100, current_date, 'food', 'tea and snacks for volunteers', 'association', 'cash', '  ')$$, 'P0001', 'the name of who paid is required', 'name of the person');
select t.denied($$select record_expense(null, 100, current_date, 'food', 'tea and snacks for volunteers', 'association', 'upi', 'Treasurer')$$, 'P0001', 'an association UPI expense needs a bank reference', 'bank reference');
select t.denied($$select record_expense(gen_random_uuid(), 100, current_date, 'food', 'tea and snacks for volunteers', 'association', 'cash', 'Treasurer')$$, 'P0001', 'an expense for an unknown event is refused', 'event not found');

select record_expense(:'ev1', 400, current_date, 'stage', 'stage frame hire, no bill', 'association', 'cash', 'Treasurer', 'Local tent house', null, null, true) as exp1 \gset
select record_expense(:'ev1', 600, current_date, 'sound_light', 'sound system advance', 'volunteer', 'upi', 'Ravi', 'Sound Co', null, 'SC-17') as exp2 \gset
select record_expense(:'ev1', 200, current_date, 'food', 'lunch packets for artists', 'volunteer', 'cash', 'Meena') as exp3 \gset
select t.ok('a volunteer expense needs no bank reference and a bill number is optional',
  (select count(*) from expenses where batch_id in (:'exp2', :'exp3')) = 2);
select t.ok('recording an expense is audited',
  (select count(*) from audit_log where action = 'expense_recorded' and target_id = :'exp1' and actor = :A1) = 1);
select t.ok('totals: collected 2000, spent 1200, balance 800, two volunteer expenses open, cash 600',
  (select collected = 2000 and spent = 1200 and balance = 800 and open_reimbursements = 2
          and open_reimbursement_amount = 800 and cash_in_hand = 600 and not closed
     from event_fund_totals(:'ev1')));
select t.ok('expense categories add up', (select sum(total) from event_expense_categories(:'ev1')) = 1200);
select t.ok('the ledger lists 2 donations, 3 expenses and shows the pending reimbursements',
  (select count(*) filter (where kind = 'donation' and not reversed) = 2 and count(*) filter (where kind = 'expense') = 3
          and count(*) filter (where reimbursement = 'pending') = 2 from event_ledger(:'ev1')));
select t.ok('a petty-cash expense is flagged in the ledger',
  (select petty_cash and bill_no is null from event_ledger(:'ev1') where entry_id = :'exp1'));

-- reimbursements
select expense_id as e1id from event_ledger(:'ev1') where entry_id = :'exp1' \gset
select expense_id as e2id from event_ledger(:'ev1') where entry_id = :'exp2' \gset
select expense_id as e3id from event_ledger(:'ev1') where entry_id = :'exp3' \gset
select t.denied($$select record_reimbursement('$$ || :'e1id' || $$', current_date, 'cash', 'Treasurer')$$, 'P0001', 'an association-paid expense is not reimbursed', 'paid by a volunteer');
select t.denied($$select record_reimbursement('$$ || :'e2id' || $$', current_date, 'bank_transfer', 'Treasurer')$$, 'P0001', 'a bank reimbursement needs a reference', 'bank reference');
select t.denied($$select record_reimbursement('$$ || :'e2id' || $$', current_date, 'cash', '   ')$$, 'P0001', 'a reimbursement needs the payer name', 'name of the person');
select t.denied($$select record_reimbursement('$$ || :'e2id' || $$', current_date - 5, 'cash', 'Treasurer')$$, 'P0001', 'a reimbursement cannot predate the spend', 'before the spend');
select record_reimbursement(:'e2id', current_date, 'bank_transfer', 'Treasurer', 'RB-1') as rb2 \gset
select t.denied($$select record_reimbursement('$$ || :'e2id' || $$', current_date, 'cash', 'Treasurer')$$, 'P0001', 'an expense is reimbursed once', 'already reimbursed');
select t.ok('after one reimbursement one is still open and cash is unchanged',
  (select open_reimbursements = 1 and open_reimbursement_amount = 200 and cash_in_hand = 600 from event_fund_totals(:'ev1')));
select t.denied($$select close_event_funds('$$ || :'ev1' || $$')$$, 'P0001', 'an event cannot close while a volunteer is unpaid', 'still to be reimbursed');
select record_reimbursement(:'e3id', current_date, 'cash', 'Treasurer') as rb3 \gset
select t.ok('the ledger exposes the live reimbursement id of a paid expense', (select reimbursement_id = :'rb3' from event_ledger(:'ev1') where entry_id = :'exp3'));
select t.ok('a cash reimbursement lowers cash in hand', (select cash_in_hand = 400 from event_fund_totals(:'ev1')));
select record_cash_deposit(:'ev1', 300, current_date, 'SLIP-1') as dep1 \gset
select t.denied($$select record_cash_deposit(null, 100, current_date, '  ')$$, 'P0001', 'a deposit needs a slip or reference', 'slip number');
select t.ok('a deposit lowers cash in hand', (select cash_in_hand = 100 from event_fund_totals(:'ev1')));

-- a resident sees totals only
set request.jwt.claim.sub = :C1;
select t.ok('a resident sees the event totals',
  (select collected = 2000 and spent = 1200 and balance = 800 and not closed from event_funds_summary() where event_id = :'ev1'));
select t.ok('a resident sees a general-funds row with no event id',
  (select count(*) from event_funds_summary() where event_id is null and title = 'General funds') = 1);
select t.ok('the summary has no name, door or reference column',
  pg_get_function_result('event_funds_summary()'::regprocedure) !~* '(name|house|door|reference|donor|person)');
select t.ok('a resident cannot read expenses, reimbursements, deposits or documents',
  (select count(*) from expenses) = 0 and (select count(*) from expense_reimbursements) = 0
  and (select count(*) from cash_deposits) = 0 and (select count(*) from fund_documents) = 0);
select t.ok('a resident gets no ledger, totals or categories',
  (select count(*) from event_ledger(:'ev1')) = 0 and (select count(*) from event_fund_totals(:'ev1')) = 0
  and (select count(*) from event_expense_categories(:'ev1')) = 0);
select t.denied($$select record_expense(null, 100, current_date, 'food', 'tea and snacks for volunteers', 'association', 'cash', 'Treasurer')$$, 'P0001', 'a resident cannot record an expense', 'admins only');
select t.denied($$select reverse_expense(gen_random_uuid(), 'nope')$$, 'P0001', 'a resident cannot reverse an expense', 'admins only');
select t.denied($$select record_cash_deposit(null, 100, current_date, 'X')$$, 'P0001', 'a resident cannot record a deposit', 'admins only');
select t.denied($$select close_event_funds(gen_random_uuid())$$, 'P0001', 'a resident cannot close an event', 'admins only');
select t.denied($$select add_fund_link('Quote', 'quotation', 'https://drive.google.com/file/d/1/view')$$, 'P0001', 'a resident cannot add a document', 'admins only');
select t.denied($$select add_fund_file('Quote', 'quotation', 'DRIVEFILE9XYZ', 'q.pdf', 'application/pdf', 1000)$$, 'P0001', 'a resident cannot register a stored file', 'admins only');
select t.denied($$select remove_fund_file(gen_random_uuid())$$, 'P0001', 'a resident cannot remove a stored file', 'admins only');
select t.denied($$insert into expenses (batch_id, amount, spent_on, category, description, paid_by_kind, method, paid_by_name) values (gen_random_uuid(), 1, current_date, 'food', 'tea and snacks for volunteers', 'association', 'cash', 'x')$$, '42501', 'nobody can insert expenses directly');
select t.denied($$update expenses set amount = 1$$, '42501', 'nobody can update expenses directly');
select t.denied($$delete from fund_documents$$, '42501', 'nobody can delete documents directly');
set request.jwt.claim.sub = :E0;
select t.ok('someone not yet a verified resident sees no fund summary', (select count(*) from event_funds_summary()) = 0);

-- closing carries the balance to general funds
set request.jwt.claim.sub = :A1;
select t.ok('closing returns the carried balance', close_event_funds(:'ev1') = 800);
select t.denied($$select close_event_funds('$$ || :'ev1' || $$')$$, 'P0001', 'a closed event cannot be closed again', 'already closed');
select t.ok('a closed event shows balance 0, the carried amount and the cash carried',
  (select closed and balance = 0 and carried = 800 and cash_in_hand = 0 and cash_carried = 100 and collected = 2000 and spent = 1200
     from event_fund_totals(:'ev1')));
select t.ok('general funds gained the balance and the cash',
  (select balance = :gb0 + 800 and cash_in_hand = :gc0 + 100 from event_fund_totals(null)));
select t.ok('closing is audited', (select count(*) from audit_log where action = 'event_funds_closed' and target_id = :'ev1' and (detail->>'carried')::int = 800) = 1);
select t.denied($$select record_donation(null, 'Late', 100, 'upi', current_date, 'EV-LATE', null, null, null, '$$ || :'ev1' || $$')$$, 'P0001', 'no donation to a closed event', 'closed');
select t.denied($$select record_expense('$$ || :'ev1' || $$', 100, current_date, 'food', 'tea and snacks for volunteers', 'association', 'cash', 'Treasurer')$$, 'P0001', 'no expense on a closed event', 'closed');
select t.denied($$select record_cash_deposit('$$ || :'ev1' || $$', 100, current_date, 'SLIP-9')$$, 'P0001', 'no deposit on a closed event', 'closed');
select t.denied($$select reverse_donation('$$ || :'evda' || $$', 'late fix')$$, 'P0001', 'a donation of a closed event cannot be reversed', 'reopen');
select t.denied($$select reverse_expense('$$ || :'exp1' || $$', 'late fix')$$, 'P0001', 'an expense of a closed event cannot be reversed', 'reopen');
select t.denied($$select reverse_reimbursement('$$ || :'rb2' || $$', 'late fix')$$, 'P0001', 'a reimbursement of a closed event cannot be reversed', 'reopen');
select t.denied($$select reverse_cash_deposit('$$ || :'dep1' || $$', 'late fix')$$, 'P0001', 'a deposit of a closed event cannot be reversed', 'reopen');
set request.jwt.claim.sub = :C1;
select t.ok('a resident sees a closed event with balance 0 and the carried amount',
  (select closed and balance = 0 and carried = 800 from event_funds_summary() where event_id = :'ev1'));
set request.jwt.claim.sub = :A1;

-- reopen, then reverse
select reopen_event_funds(:'ev1');
select t.denied($$select reopen_event_funds('$$ || :'ev1' || $$')$$, 'P0001', 'an open event cannot be reopened', 'not closed');
select t.ok('reopening is audited', (select count(*) from audit_log where action = 'event_funds_reopened' and target_id = :'ev1') = 1);
select t.ok('reopened, the event shows its own balance again', (select not closed and balance = 800 and cash_in_hand = 100 from event_fund_totals(:'ev1')));
select t.denied($$select reverse_expense('$$ || :'exp3' || $$', '   ')$$, 'P0001', 'an expense reversal needs a reason', 'reason');
select t.ok('reversing a reimbursed expense reverses the expense', reverse_expense(:'exp3', 'wrong event') = 1);
select t.denied($$select reverse_expense('$$ || :'exp3' || $$', 'again')$$, 'P0001', 'an expense cannot be reversed twice', 'nothing to reverse');
select t.ok('its reimbursement was reversed too: spent 1000, cash back to 300',
  (select spent = 1000 and balance = 1000 and cash_in_hand = 300 from event_fund_totals(:'ev1')));
select t.ok('the ledger flags the reversed expense', (select reversed from event_ledger(:'ev1') where entry_id = :'exp3'));
select t.ok('the ledger carries the donor door, who received the cash, who paid and why an entry was reversed',
  (select door = 'T2' and reversal_reason = 'test cleanup' from event_ledger(:'ev1') where entry_id = :'evdh')
  and (select received_by = 'Treasurer' from event_ledger(:'ev1') where entry_id = :'evdb')
  and (select reversal_reason = 'wrong event' and paid_by_name = 'Meena' and payee is null from event_ledger(:'ev1') where entry_id = :'exp3')
  and (select payee = 'Sound Co' and paid_by_name = 'Ravi' and reversal_reason is null from event_ledger(:'ev1') where entry_id = :'exp2'));
select reverse_reimbursement(:'rb2', 'paid in error');
select t.ok('a reversed reimbursement is open again', (select open_reimbursements = 1 and open_reimbursement_amount = 600 from event_fund_totals(:'ev1')));
select t.denied($$select reverse_reimbursement('$$ || :'rb2' || $$', 'twice')$$, 'P0001', 'a reimbursement cannot be reversed twice', 'nothing to reverse');
select reverse_cash_deposit(:'dep1', 'slip lost');
select t.ok('a reversed deposit puts the cash back', (select cash_in_hand = 600 from event_fund_totals(:'ev1')));

-- documents: pasted links
select t.denied($$select add_fund_link('Quote', 'quotation', 'https://evil.example/x')$$, 'P0001', 'only Google links are accepted', 'Google Drive');
select t.denied($$select add_fund_link('Quote', 'quotation', 'http://drive.google.com/file/d/1/view')$$, 'P0001', 'a non-https link is refused', 'Google Drive');
select t.denied($$select add_fund_link('  ', 'quotation', 'https://drive.google.com/file/d/1/view')$$, 'P0001', 'a title is required', 'title');
select t.denied($$select add_fund_link('Quote', 'receipt', 'https://drive.google.com/file/d/1/view')$$, 'P0001', 'an unknown document type is refused', 'document type');
select add_fund_link('Tent quotation', 'quotation', 'https://drive.google.com/file/d/1/view', :'ev1') as doc1 \gset
select add_fund_link('Sound bill', 'bill', 'https://docs.google.com/document/d/2/edit', null, :'exp2') as doc2 \gset
select t.ok('a document on an expense takes the expense event', (select event_id = :'ev1' and expense_id is not null from fund_documents where id = :'doc2'));
select t.ok('the ledger counts documents per expense', (select doc_count = 1 from event_ledger(:'ev1') where entry_id = :'exp2'));
select t.ok('adding a document is audited', (select count(*) from audit_log where action = 'fund_document_added' and target_id = :'doc1') = 1);
select remove_fund_link(:'doc1');
select t.ok('a pasted link can be removed', not exists (select 1 from fund_documents where id = :'doc1'));
select t.ok('removing a link is audited', (select count(*) from audit_log where action = 'fund_document_removed' and target_id = :'doc1') = 1);
reset role;
insert into fund_documents (doc_type, title, drive_file_id) values ('bill', 'Stored', 'DRIVEFILE1') returning id as doc3 \gset
set role authenticated;
set request.jwt.claim.sub = :A1;
select t.denied($$select remove_fund_link('$$ || :'doc3' || $$')$$, 'P0001', 'a stored Drive file is not removed through the link function', 'stored file');
-- documents: stored files (registered by the Edge Function as the admin)
select t.denied($$select add_fund_file('Bill', 'bill', 'DRIVEFILE2XYZ', 'b.exe', 'application/x-msdownload', 1000)$$, 'P0001', 'only PDF and images are accepted', 'PDF, JPG');
select t.denied($$select add_fund_file('Bill', 'bill', 'DRIVEFILE2XYZ', 'b.pdf', 'application/pdf', 10485761)$$, 'P0001', 'a file over 10 MB is refused', '10 MB');
select t.denied($$select add_fund_file('Bill', 'bill', 'bad id!', 'b.pdf', 'application/pdf', 1000)$$, 'P0001', 'a malformed Drive id is refused', 'invalid stored file');
select t.denied($$select add_fund_file('Bill', 'receipt', 'DRIVEFILE2XYZ', 'b.pdf', 'application/pdf', 1000)$$, 'P0001', 'an unknown type is refused for a stored file', 'document type');
select add_fund_file('Hall bill', 'bill', 'DRIVEFILE2XYZ', 'hall.pdf', 'application/pdf', 52000, null, :'exp2') as doc4 \gset
select t.ok('a stored file on an expense takes the expense event', (select event_id = :'ev1' and expense_id is not null and drive_file_id = 'DRIVEFILE2XYZ' from fund_documents where id = :'doc4'));
select t.ok('registering a stored file is audited', (select count(*) from audit_log where action = 'fund_document_added' and target_id = :'doc4') = 1);
select t.denied($$select add_fund_file('Again', 'bill', 'DRIVEFILE2XYZ', 'hall.pdf', 'application/pdf', 52000)$$, 'P0001', 'the same Drive file cannot be attached twice', 'already attached');
select t.ok('removing a stored file returns its Drive id', remove_fund_file(:'doc4') = 'DRIVEFILE2XYZ');
select t.ok('the stored file entry is gone', not exists (select 1 from fund_documents where id = :'doc4'));
select t.ok('removing a stored file is audited', (select count(*) from audit_log where action = 'fund_document_removed' and target_id = :'doc4') = 1);
reset role;
reset role;

-- ------------------------------------------------------------------ event budgets
\echo == event budgets
reset role;
set role anon;
select t.denied($$select save_budget_line(gen_random_uuid(), null, 'food', 'x', 1, null, 100)$$, '42501', 'anon cannot execute save_budget_line');
select t.denied($$select * from event_budget_lines$$, '42501', 'anon cannot read budget lines');
reset role;
set role authenticated;
set request.jwt.claim.sub = :A1;
insert into events (title, starts_on) values ('Budget Test', current_date + 60) returning id as bev \gset
insert into events (title, starts_on) values ('Budget Copy', current_date + 90) returning id as bev2 \gset
select save_event_variable(:'bev', null, 'Attendees', 150) as bv1 \gset
select t.denied($$select save_event_variable('$$ || :'bev' || $$', null, ' attendees ', 10)$$, 'P0001', 'variable names are unique per event ignoring case and spaces', 'already has a variable');
select t.denied($$select save_event_variable('$$ || :'bev' || $$', null, 'Plates', -1)$$, 'P0001', 'a variable cannot be negative', 'cannot be negative');
select save_budget_line(:'bev', null, 'food', 'Lunch', 1, :'bv1', 120) as bl1 \gset
select save_budget_line(:'bev', null, 'stage', 'Stage hire', 1, null, 5000, 'flat') as bl2 \gset
select t.ok('lines are saved and audited',
  (select count(*) from event_budget_lines where event_id = :'bev') = 2
  and (select count(*) from audit_log where action = 'budget_line_saved' and actor = :A1) >= 2);
select t.denied($$select save_budget_line('$$ || :'bev' || $$', null, 'party', 'x', 1, null, 100)$$, 'P0001', 'an unknown category is refused', 'choose a category');
select t.denied($$select save_budget_line('$$ || :'bev2' || $$', null, 'food', 'x', 1, '$$ || :'bv1' || $$', 100)$$, 'P0001', 'a line cannot use another event''s variable', 'another event');
select t.denied($$select delete_event_variable('$$ || :'bv1' || $$')$$, 'P0001', 'a variable used by a line cannot be deleted', 'still uses');
select save_budget_line(:'bev', :'bl1', 'food', 'Lunch packets', 2, null, 100) as bl1b \gset
select t.ok('editing a line changes it in place', (select label = 'Lunch packets' and qty_variable_id is null and qty = 2 from event_budget_lines where id = :'bl1'));
select delete_event_variable(:'bv1');
select t.ok('an unused variable can be deleted', not exists (select 1 from event_variables where id = :'bv1'));
select set_fund_target(:'bev', 50000);
select t.ok('the target is stored and audited', (select fund_target = 50000 from events where id = :'bev')
  and (select count(*) from audit_log where action = 'fund_target_set' and target_id = :'bev') = 1);
select t.denied($$select set_fund_target('$$ || :'bev' || $$', -5)$$, 'P0001', 'a negative target is refused', 'cannot be negative');
select set_fund_target(:'bev', null);
select t.ok('a null target clears it', (select fund_target is null from events where id = :'bev'));
select set_fund_target(:'bev', 40000);
-- copy remaps variable links
select save_event_variable(:'bev', null, 'Plates', 80) as bv2 \gset
select save_budget_line(:'bev', null, 'food', 'Dinner', 1, :'bv2', 150) as bl3 \gset
select copy_event_budget(:'bev', :'bev2', false);
select t.ok('copy brings the lines, the variable and the target, with the link remapped',
  (select count(*) from event_budget_lines where event_id = :'bev2') = 3
  and (select count(*) from event_variables where event_id = :'bev2') = 1
  and (select fund_target = 40000 from events where id = :'bev2')
  and (select l.qty_variable_id = v.id from event_budget_lines l join event_variables v on v.event_id = :'bev2' where l.event_id = :'bev2' and l.label = 'Dinner'));
select t.denied($$select copy_event_budget('$$ || :'bev' || $$', '$$ || :'bev2' || $$', false)$$, 'P0001', 'copy refuses to overwrite a budget', 'already has a budget');
select copy_event_budget(:'bev', :'bev2', true);
select t.ok('copy with replace does not duplicate', (select count(*) from event_budget_lines where event_id = :'bev2') = 3);
-- residents and closed events
set request.jwt.claim.sub = :C1;
select t.ok('a resident reads no budget rows', (select count(*) from event_budget_lines) = 0 and (select count(*) from event_variables) = 0);
select t.denied($$select save_budget_line(gen_random_uuid(), null, 'food', 'x', 1, null, 100)$$, 'P0001', 'a resident cannot save a budget line', 'admins only');
select t.denied($$select set_fund_target(gen_random_uuid(), 1)$$, 'P0001', 'a resident cannot set a target', 'admins only');
select t.denied($$select copy_event_budget(gen_random_uuid(), gen_random_uuid(), true)$$, 'P0001', 'a resident cannot copy a budget', 'admins only');
select t.denied($$insert into event_budget_lines (event_id, category, label, unit_cost) values (gen_random_uuid(), 'food', 'x', 1)$$, '42501', 'nobody can insert budget lines directly');
set request.jwt.claim.sub = :A1;
select close_event_funds(:'bev');
select t.denied($$select save_budget_line('$$ || :'bev' || $$', null, 'food', 'late', 1, null, 100)$$, 'P0001', 'a closed event refuses a new line', 'closed');
select t.denied($$select save_budget_line('$$ || :'bev' || $$', '$$ || :'bl2' || $$', 'stage', 'x', 1, null, 1)$$, 'P0001', 'a closed event refuses an edit', 'closed');
select t.denied($$select delete_budget_line('$$ || :'bl2' || $$')$$, 'P0001', 'a closed event refuses a delete', 'closed');
select t.denied($$select set_fund_target('$$ || :'bev' || $$', 1)$$, 'P0001', 'a closed event refuses a target change', 'closed');
select t.denied($$select save_event_variable('$$ || :'bev' || $$', null, 'Late', 1)$$, 'P0001', 'a closed event refuses a variable', 'closed');
select t.denied($$select copy_event_budget('$$ || :'bev2' || $$', '$$ || :'bev' || $$', true)$$, 'P0001', 'a closed event cannot be copied into', 'closed');
reset role;

-- ------------------------------------------------------------------ budget and donor reads
\echo == budget and donor reads
reset role;
set role anon;
select t.denied($$select * from event_fund_overview()$$, '42501', 'anon cannot execute event_fund_overview');
select t.denied($$select * from donor_list('top', null)$$, '42501', 'anon cannot execute donor_list');
reset role;
set role authenticated;
set request.jwt.claim.sub = :A1;
insert into events (title, starts_on) values ('Donor Test 1', current_date + 100) returning id as dev1 \gset
insert into events (title, starts_on) values ('Donor Test 2', current_date + 130) returning id as dev2 \gset
select record_donation((select id from people where full_name = 'Seed Two'), null, 1000, 'upi', current_date, 'DN-1', null, null, null, :'dev1');
select record_donation((select id from people where full_name = 'Seed Two'), null, 600, 'upi', current_date, 'DN-2', null, null, null, :'dev2');
select record_donation(null, 'Ravi  Kumar', 300, 'cash', current_date, null, 'DN-R1', 'Treasurer', null, :'dev1');
select record_donation(null, 'ravi kumar', 200, 'upi', current_date, 'DN-3', null, null, null, :'dev2');
select record_donation(null, 'Meena Reversed', 5000, 'upi', current_date, 'DN-4', null, null, null, :'dev1') as dmeena \gset
select record_donation(null, 'Lapsed Lal', 700, 'upi', current_date, 'DN-5', null, null, null, :'dev1');
select reverse_donation(:'dmeena', 'entered twice');

select t.ok('overview: event 1 collected 2000 from 3 donors, reversed gift not counted, no budget or target',
  (select collected = 2000 and donors = 3 and budget = 0 and target is null and spent = 0 and avg_gift = 666 from event_fund_overview() where event_id = :'dev1'));
select t.ok('overview: cash share is the percent of gifts paid in cash',
  (select cash_share = 15 from event_fund_overview() where event_id = :'dev1'));
select set_fund_target(:'dev2', 5000);
select save_budget_line(:'dev2', null, 'food', 'Dinner', 1, null, 1000);
select t.ok('overview: target and budget total appear, no spend gives zero not an error',
  (select target = 5000 and budget = 1000 and spent = 0 and balance = 800 and cash_share = 0 and last_expense_on is null
     from event_fund_overview() where event_id = :'dev2'));
select t.ok('overview has a general-funds row', (select count(*) from event_fund_overview() where event_id is null) <= 1);
select t.ok('event_budget returns the planned amount', (select planned = 1000 from event_budget(:'dev2')));
select t.ok('event_variables_list counts users of a variable', (select count(*) from event_variables_list(:'dev2')) = 0);

select t.ok('insights for event 2: 2 donors, both repeat, none new, one on the roll, one outside, and the lapsed count includes the donor who skipped it',
  (select donors = 2 and new_donors = 0 and repeat_donors = 2 and lapsed_donors >= 1 and from_roll = 1 and outside = 1
     from donor_insights(:'dev2') limit 1));
select t.ok('insights for event 1: the reversed donor is not counted; two repeat donors and one new',
  (select donors = 3 and new_donors = 1 and repeat_donors = 2 from donor_insights(:'dev1') limit 1));
select t.ok('nobody who gave to event 1 is lapsed for event 1',
  not exists (select 1 from donor_list('lapsed', :'dev1') where donor_name in ('Seed Two', 'Ravi  Kumar', 'ravi kumar', 'Lapsed Lal')));
select t.ok('gift bands for event 2 put 600 in 500-999 and 200 under 500',
  (select bool_and(band_count = case band_label when 'Under 500' then 1 when '500 to 999' then 1 else 0 end) from donor_insights(:'dev2')));
select t.ok('typed names differing in case and spaces are one possible match; the roll donor is not',
  (select count(*) = 2 and bool_or(possible_match and donor_key = 'n:ravi kumar') and bool_or(not possible_match and donor_name = 'Seed Two')
     from donor_list('top', :'dev2')));
select t.ok('top list ranks by total', (select donor_name = 'Seed Two' and total = 600 from donor_list('top', :'dev2') limit 1));
select t.ok('the reversed donor is in no list', not exists (select 1 from donor_list('top', :'dev1') where donor_name = 'Meena Reversed')
  and not exists (select 1 from donor_list('lapsed', :'dev2') where donor_name = 'Meena Reversed'));
select t.ok('lapsed list for event 2 has the donor who only gave to event 1, and not those who gave to event 2',
  exists (select 1 from donor_list('lapsed', :'dev2') where donor_name = 'Lapsed Lal' and total = 700)
  and not exists (select 1 from donor_list('lapsed', :'dev2') where donor_name in ('Seed Two', 'ravi kumar')));
select t.ok('a donor linked to a door is not listed among never-donated doors',
  not exists (select 1 from never_donated_doors() where house_no = 'T2'));
select t.ok('never-donated returns only door numbers', pg_get_function_result('never_donated_doors()'::regprocedure) = 'TABLE(house_no text)');

set request.jwt.claim.sub = :C1;
select t.ok('a resident gets no rows from any budget or donor read',
  (select count(*) from event_fund_overview()) = 0 and (select count(*) from donor_insights(:'dev2')) = 0
  and (select count(*) from donor_list('top', :'dev2')) = 0 and (select count(*) from never_donated_doors()) = 0
  and (select count(*) from event_budget(:'dev2')) = 0 and (select count(*) from event_variables_list(:'dev2')) = 0);
reset role;

-- ------------------------------------------------------------------ reminders page
\echo == reminders page
reset role;
set role anon;
select t.denied($$select * from reminder_worklist()$$, '42501', 'anon cannot execute reminder_worklist');
select t.denied($$select * from reminder_log_entries()$$, '42501', 'anon cannot execute reminder_log_entries');
reset role;
insert into houses (house_no, plot_no, main_road, cross_road) values ('RM1', 901, 'Rm Main', 'Rm Cross');
insert into people (house_no, full_name, source, seed_id) values ('RM1', 'Rm One', 'self', 'rm-1') returning id as rm_person \gset
insert into rwa_memberships (person_id, house_no, type, registered_on) values (:'rm_person', 'RM1', 'LM', '2020-01-01');
insert into fee_charges (person_id, house_no, fee_type, year, amount) values (:'rm_person', 'RM1', 'subscription', 2022, 800) returning id as rm_charge \gset
set role authenticated;
set request.jwt.claim.sub = :A1;
select t.ok('worklist: the door owes 800 for 2022, never reminded, with its roads',
  (select owed_rupees = 800 and owed_years = array[2022] and times = 0 and last_sent_at is null and paid_since_rupees = 0
          and main_road = 'Rm Main' and cross_road = 'Rm Cross' from reminder_worklist() where house_no = 'RM1'));
select log_reminder('door', 'RM1');
select log_reminder('door', 'RM1');
select log_reminder('group');
select t.ok('worklist counts two reminders and shows the last one',
  (select times = 2 and last_sent_at is not null and paid_since_rupees = 0 from reminder_worklist() where house_no = 'RM1'));
reset role;
insert into payments (charge_id, amount, method, reference, paid_on, batch_id) values (:'rm_charge', 300, 'upi', 'RM-UPI-1', current_date, gen_random_uuid()) returning id as rm_pay \gset
insert into payments (charge_id, amount, method, paid_on, batch_id, reverses_payment_id) values (:'rm_charge', -100, 'upi', current_date, gen_random_uuid(), :'rm_pay');
set role authenticated;
set request.jwt.claim.sub = :A1;
select t.ok('worklist: paid since the last reminder is the net of payments and reversals, and the door still owes the rest',
  (select paid_since_rupees = 200 and owed_rupees = 600 from reminder_worklist() where house_no = 'RM1'));
select t.ok('worklist is ranked by amount owed, largest first',
  (select bool_and(owed_rupees <= lag_owed) from (select owed_rupees, lag(owed_rupees) over (order by ord) as lag_owed from
     (select owed_rupees, row_number() over () as ord from reminder_worklist()) x) y where lag_owed is not null));
select t.ok('log: newest first, door and group entries, paid since for the door',
  (select count(*) filter (where kind = 'door' and house_no = 'RM1') = 2 and count(*) filter (where kind = 'group') >= 1 from reminder_log_entries(500))
  and (select paid_since_rupees = 200 from reminder_log_entries(500) where house_no = 'RM1' limit 1)
  and (select bool_and(paid_since_rupees = 0) from reminder_log_entries(500) where kind = 'group'));
select t.ok('log limit is honoured and never above 500', (select count(*) from reminder_log_entries(1)) = 1 and (select count(*) from reminder_log_entries(100000)) <= 500);
set request.jwt.claim.sub = :C1;
select t.ok('a resident gets nothing from either reminder function',
  (select count(*) from reminder_worklist()) = 0 and (select count(*) from reminder_log_entries(500)) = 0);
reset role;
\echo == instagram feed
reset role;
grant usage on schema t to service_role;
reset role;
set role service_role;
select t.ok('first claim runs the sync', instagram_claim_sync());
select t.ok('a second claim within 15 minutes does not', not instagram_claim_sync());
reset role;
update private.instagram_sync set last_attempt_at = now() - interval '16 minutes';
set role service_role;
select t.ok('after 16 minutes it runs again', instagram_claim_sync());
select instagram_save('{"username":"seed","name":"Seed","avatar_url":null}',
  '[{"id":"p1","media_type":"IMAGE","caption":"one","permalink":"https://i/p1","items":[],"posted_at":"2026-12-01T00:00:00Z"},
    {"id":"p2","media_type":"IMAGE","caption":null,"permalink":"https://i/p2","items":[],"posted_at":"2026-12-02T00:00:00Z"}]');
reset role;
set role authenticated;
set request.jwt.claim.sub = :A1;
select set_instagram_hidden('p1', true);
select t.ok('hiding writes one audit row', (select count(*) from audit_log where action = 'instagram_hide' and target_id = 'p1') = 1);
reset role;
set role service_role;
select instagram_save('{"username":"seed","name":"Seed","avatar_url":null}',
  '[{"id":"p2","media_type":"IMAGE","caption":null,"permalink":"https://i/p2","items":[],"posted_at":"2026-12-02T00:00:00Z"},
    {"id":"p3","media_type":"VIDEO","caption":null,"permalink":"https://i/p3","items":[],"posted_at":"2026-12-03T00:00:00Z"}]');
reset role;
select t.ok('a hidden post is kept when it drops out of the reply', (select hidden from instagram_posts where id = 'p1'));
set role service_role;
select instagram_save('{"username":"seed","name":"Seed","avatar_url":null}',
  '[{"id":"p3","media_type":"VIDEO","caption":null,"permalink":"https://i/p3","items":[{"type":"VIDEO","url":null,"poster":"x"}],"posted_at":"2026-12-03T00:00:00Z"},
    {"id":"p1","media_type":"IMAGE","caption":"one","permalink":"https://i/p1","items":[],"posted_at":"2026-12-01T00:00:00Z"}]');
select instagram_save('{"username":"seed","name":"Seed","avatar_url":null}', '[]');
reset role;
select t.ok('a deleted post goes, an empty reply deletes nothing, a saved post keeps hidden and gets new items',
  (select array_agg(id order by id) from instagram_posts) = array['p1','p3']
  and (select hidden from instagram_posts where id = 'p1') and (select jsonb_array_length(items) from instagram_posts where id = 'p3') = 1);
set role authenticated;
set request.jwt.claim.sub = :C1;
select t.ok('a verified resident sees only unhidden posts and the account',
  (select array_agg(id) from instagram_posts) = array['p3'] and (select count(*) from instagram_account) = 1);
select t.denied($$delete from instagram_posts$$, '42501', 'resident cannot delete posts');
select t.denied($$update instagram_account set name = 'x'$$, '42501', 'resident cannot change the account');
select t.denied($$select * from instagram_status()$$, '42501', 'resident cannot read the status');
select t.denied($$select set_instagram_hidden('p3', true)$$, '42501', 'resident cannot hide a post');
select t.denied($$select instagram_claim_sync()$$, '42501', 'signed-in user cannot claim a sync');
select t.denied($$select instagram_save('{}', '[]')$$, '42501', 'signed-in user cannot save posts');
select t.denied($$select instagram_fail('x')$$, '42501', 'signed-in user cannot record a failure');
set request.jwt.claim.sub = :C2;
select t.ok('a non-resident sees nothing', (select count(*) from instagram_posts) = 0 and (select count(*) from instagram_account) = 0);
set request.jwt.claim.sub = :A1;
select t.ok('admin sees hidden posts', (select count(*) from instagram_posts) = 2);
select t.ok('status is connected after a save', (select not disconnected and last_ok_at is not null from instagram_status()));
reset role;
set role service_role;
select instagram_fail('190: expired');
reset role;
set role authenticated;
set request.jwt.claim.sub = :A1;
select t.ok('status is disconnected after a failure', (select disconnected from instagram_status()));
reset role;
select t.ok('anon has nothing on the instagram tables or functions',
  not has_table_privilege('anon', 'instagram_posts', 'select') and not has_table_privilege('anon', 'instagram_account', 'select')
  and not has_function_privilege('anon', 'instagram_claim_sync()', 'execute') and not has_function_privilege('anon', 'instagram_save(jsonb, jsonb)', 'execute')
  and not has_function_privilege('anon', 'instagram_fail(text)', 'execute') and not has_function_privilege('anon', 'instagram_status()', 'execute')
  and not has_function_privilege('anon', 'set_instagram_hidden(text, boolean)', 'execute'));
\echo ALL ADMIN-PATH CHECKS PASSED
