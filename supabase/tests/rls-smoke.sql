-- RLS smoke test. Run on a scratch database after auth-stub.sql and the migrations (see supabase/tests/README.md).
\set ON_ERROR_STOP 1
grant select, insert, update, delete on all tables in schema public to authenticated;
-- re-apply column restriction after the blanket grant above (Supabase grants table-wide by default too)
revoke update on people from authenticated;
grant update (full_name, age, gender, relative_type, relative_name, phone, show_phone, hidden_from_directory) on people to authenticated;
insert into auth.users values ('00000000-0000-0000-0000-00000000000a'),('00000000-0000-0000-0000-00000000000b'),
 ('00000000-0000-0000-0000-0000000000c1'),('00000000-0000-0000-0000-0000000000c2'),('00000000-0000-0000-0000-0000000000e1');
insert into houses (house_no, plot_no) values ('91A', 91), ('92', 92), ('13-5C', 13);
insert into house_invites values ('91A', encode(digest('ABCD1234','sha256'),'hex')), ('92', encode(digest('ZZZZ9999','sha256'),'hex'));
insert into people (house_no, full_name, age, gender, source, seed_id) values ('91A','Seed Owner',60,'M','voter_roll_342','S0001'),('92','Neighbour',40,'F','voter_roll_342','S0002');
-- bootstrap: two admins (A proposes B, B approves... bootstrap inserted directly)
insert into committee_roles (user_id, role, term_start, term_end, proposed_by, approved_by, approved_at)
values ('00000000-0000-0000-0000-00000000000a','secretary','2026-01-01','2027-12-31',null,'00000000-0000-0000-0000-00000000000b',now());

set role authenticated;
-- resident c1 claims 91A as owner
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select 'houses visible', count(*) from houses;
select 'invites visible to resident (expect 0)', count(*) from house_invites;
select 'people visible before verify (expect 0)', count(*) from people;
select 'bad code returns null (expect t)', claim_house('91A','wrong','owner','C One') is null;
select claim_house('91A','abcd1234','owner','C One','9999') is not null as claimed;
-- c1 cannot approve own owner claim
do $$ begin perform approve_claim((select id from house_claims limit 1)); raise exception 'should have failed'; exception when others then raise notice 'self-approve blocked: %', sqlerrm; end $$;
-- admin approves, linking seed row
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select approve_claim((select id from house_claims where house_no='91A'), (select id from people where seed_id='S0001'));
select 'house status', status from houses where house_no='91A';
-- tenant c2 claims 91A; primary contact c1 approves
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c2';
select claim_house('91A','ABCD1234','tenant','C Two') is not null;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select 'c1 sees people', count(*) from people;  -- own house only: 2 (seed owner + c2 not yet)
select approve_claim((select id from house_claims where full_name='C Two'));
select 'c1 sees people after', count(*), string_agg(full_name, ',') from people;
select 'neighbour age visible to c1 (expect 0)', count(*) from people where house_no='92';
select 'directory', * from directory();
-- c1 cannot move themselves to another house
do $$ begin update people set house_no='92' where user_id=auth.uid(); raise exception 'should have failed'; exception when insufficient_privilege then raise notice 'house change blocked'; end $$;
update people set show_phone = true where user_id = auth.uid();
select 'directory after opt-in', * from directory();
-- fees: admin charges, resident sees paid/unpaid only
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into fee_charges (person_id, house_no, fee_type, year, amount)
  select id, '91A', 'subscription', 2026, 1000 from people where full_name in ('Seed Owner','C Two');
insert into payments (charge_id, amount, method, reference, paid_on, recorded_by)
  select fc.id, 1000, 'upi', 'RWA-91A-O-2026', current_date, auth.uid() from fee_charges fc join people p on p.id=fc.person_id where p.full_name='Seed Owner';
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select 'charges visible to resident (expect 0)', count(*) from fee_charges;
select 'my fees', * from my_fee_status();
-- outsider e1
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select 'outsider directory (expect 0)', count(*) from directory();
select 'outsider people (expect 0)', count(*) from people;
reset role;
select 'audit entries', count(*) from audit_log;

-- receipts bucket: admins write and read, residents see nothing
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into storage.objects (bucket_id, name) values ('receipts', 'test/receipt.jpg');
select 'admin sees receipts (expect 1)', count(*) from storage.objects where bucket_id='receipts';
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select 'resident sees receipts (expect 0)', count(*) from storage.objects where bucket_id='receipts';
do $$ begin insert into storage.objects (bucket_id, name) values ('receipts','x.jpg'); raise exception 'should have failed'; exception when insufficient_privilege then raise notice 'resident receipt upload blocked'; end $$;
reset role;

-- invite-code throttle: 5 wrong codes are logged, the 6th is refused and not logged
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select claim_house('92','bad'||g,'owner','E One') is null as wrong_code_null from generate_series(1,5) g;
reset role;
select 'bad-code rows for e1 (expect 5)', count(*) from audit_log where actor='00000000-0000-0000-0000-0000000000e1' and action='claim_bad_code';
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
do $$ begin perform claim_house('92','ZZZZ9999','owner','E One'); raise exception 'should have failed'; exception when others then raise notice 'locked out: %', sqlerrm; end $$;
reset role;
select 'bad-code rows after lockout (expect 5)', count(*) from audit_log where actor='00000000-0000-0000-0000-0000000000e1' and action='claim_bad_code';

-- anonymous access: signed-out role can read nothing and call nothing except ping()
set role anon;
do $$ begin perform count(*) from houses; raise exception 'should have failed'; exception when insufficient_privilege then raise notice 'anon table read blocked'; end $$;
do $$ begin perform is_admin(); raise exception 'should have failed'; exception when insufficient_privilege then raise notice 'anon function call blocked'; end $$;
select 'anon ping (expect 1)', ping();
reset role;

-- audit_log row size is bounded even when the caller supplies a huge house number
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select 'huge house no returns null (expect t)', claim_house(repeat('X', 100000), 'nope', 'owner', 'A Admin') is null;
reset role;
select 'max logged target_id length (expect 64)', max(length(target_id)) from audit_log where action = 'claim_bad_code';

-- residents cannot write audit rows directly
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
do $$ begin perform log_action('claim_approved', 'house_claims', 'forged'); raise exception 'should have failed'; exception when insufficient_privilege then raise notice 'direct log_action blocked'; end $$;
reset role;
