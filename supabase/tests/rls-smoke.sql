-- RLS smoke test. Run on a scratch database after auth-stub.sql and the migrations (see supabase/tests/README.md).
\set ON_ERROR_STOP 1
-- No grants here on purpose: table privileges come from the migrations, so this tests what is deployed.
insert into auth.users values ('00000000-0000-0000-0000-00000000000a'),('00000000-0000-0000-0000-00000000000b'),
 ('00000000-0000-0000-0000-0000000000c1'),('00000000-0000-0000-0000-0000000000c2'),('00000000-0000-0000-0000-0000000000e1');
insert into houses (house_no, plot_no) values ('91A', 91), ('92', 92), ('13-5C', 13);
insert into house_invites values ('91A', encode(digest('ABCD1234','sha256'),'hex')), ('92', encode(digest('ZZZZ9999','sha256'),'hex'));
insert into people (house_no, full_name, dob, gender, source, seed_id) values ('91A','Seed Owner',date '1966-01-01','M','voter_roll_342','S0001'),('92','Neighbour',date '1986-01-01','F','voter_roll_342','S0002');
-- bootstrap: two admins (A proposes B, B approves... bootstrap inserted directly)
insert into committee_roles (user_id, role, term_start, term_end, proposed_by, approved_by, approved_at)
values ('00000000-0000-0000-0000-00000000000a','secretary','2026-01-01','2027-12-31',null,'00000000-0000-0000-0000-00000000000b',now());
insert into admin_grants (user_id, is_super) values ('00000000-0000-0000-0000-00000000000a', true);

set role authenticated;
-- resident c1 claims 91A as owner
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select 'houses visible to unlinked user (expect 0)', count(*) from houses;
do $$ begin
  assert (select count(*) from houses) = 0, 'unlinked user reads no houses';
  assert (select count(*) from committee_roles) = 0, 'unlinked user reads no committee_roles';
end $$;
select 'invites visible to resident (expect 0)', count(*) from house_invites;
select 'people visible before verify (expect 0)', count(*) from people;
select 'house_import_info visible to resident (expect 0)', count(*) from house_import_info;
select 'person_import_info visible to resident (expect 0)', count(*) from person_import_info;
select 'house_heads visible to resident (expect 0)', count(*) from house_heads;
select 'person_identifiers visible to resident (expect 0)', count(*) from person_identifiers;
select 'person_phones visible to resident (expect 0)', count(*) from person_phones;
select 'admin_capabilities visible to resident (expect 0)', count(*) from admin_capabilities;
select 'person_invites visible to resident (expect 0)', count(*) from person_invites;
do $$ begin
  assert (select count(*) from person_invites) = 0, 'resident reads no person_invites';
  assert not has_table_privilege('anon', 'person_invites', 'select,insert,update,delete'), 'anon has no table privilege on person_invites';
  assert not has_table_privilege('authenticated', 'person_invites', 'insert,update,delete'), 'authenticated cannot write person_invites directly';
  assert has_function_privilege('anon', 'invite_preview(text)', 'execute'), 'anon can call invite_preview';
  assert not has_function_privilege('anon', 'redeem_invite(text)', 'execute'), 'anon cannot call redeem_invite';
  assert not has_function_privilege('anon', 'issue_invite(uuid,text,household_role)', 'execute'), 'anon cannot call issue_invite';
  assert not has_function_privilege('anon', 'revoke_invite(uuid)', 'execute'), 'anon cannot call revoke_invite';
  assert not has_function_privilege('anon', 'unlink_person(uuid)', 'execute'), 'anon cannot call unlink_person';
  assert not has_function_privilege('anon', 'list_person_invites(text)', 'execute'), 'anon cannot call list_person_invites';
  assert (select count(*) from invite_preview('no-such-token')) = 0, 'invite_preview: unknown token gives no row';
end $$;
do $$ begin perform claim_house('91A','abcd1234','owner','C One'); raise exception 'should have failed'; exception when others then raise notice 'resident claim_house blocked: %', sqlerrm; end $$;
-- claim_house is owner-only now: create the claims as the table owner (the jwt sub setting survives reset role)
reset role;
do $$ begin perform claim_house('91A','wrong','owner','C One'); raise exception 'should have failed'; exception when others then raise notice 'bad code rejected: %', sqlerrm; end $$;
select claim_house('91A','abcd1234','owner','C One','9999') is not null as claimed;
set role authenticated;
-- c1 cannot approve own owner claim
do $$ begin perform approve_claim((select id from house_claims limit 1)); raise exception 'should have failed'; exception when others then raise notice 'self-approve blocked: %', sqlerrm; end $$;
-- admin approves, linking seed row
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select approve_claim((select id from house_claims where house_no='91A'), (select id from people where seed_id='S0001'));
select 'house status', status from houses where house_no='91A';
-- tenant c2 claims 91A; primary contact c1 approves
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c2';
reset role;
select claim_house('91A','ABCD1234','tenant','C Two') is not null;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select 'c1 sees people', count(*) from people;  -- own house only: 1 (seed owner; c2 not yet approved)
-- the primary contact can no longer approve a tenant claim; an admin does
do $$ begin perform approve_claim((select id from house_claims where full_name='C Two')); raise exception 'should have failed'; exception when others then raise notice 'primary-contact approve blocked: %', sqlerrm; end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select approve_claim((select id from house_claims where full_name='C Two'));
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select 'c1 sees people after', count(*), string_agg(full_name, ',') from people;
select 'neighbour age visible to c1 (expect 0)', count(*) from people where house_no='92';
select 'directory', * from directory();
-- residents cannot edit people at all: RLS filters every update to 0 rows
do $$ declare n int; begin
  update people set house_no='92' where user_id=auth.uid(); get diagnostics n = row_count;
  assert n = 0, 'resident house change must affect 0 rows';
  update people set show_phone = true where user_id = auth.uid(); get diagnostics n = row_count;
  assert n = 0, 'resident show_phone update must affect 0 rows';
  raise notice 'resident people updates blocked (0 rows)';
end $$;
select 'directory after blocked opt-in (phone hidden)', * from directory();
-- fees: admin charges, resident sees paid/unpaid only
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into fee_charges (person_id, house_no, fee_type, year, amount, payer_kind)
  select id, '91A', 'subscription', 2026, 1000, case full_name when 'Seed Owner' then 'O' else 'T' end
  from people where full_name in ('Seed Owner','C Two');
-- a charge at another door, so c1's cross-door assertion below has something to (not) see
insert into fee_charges (person_id, house_no, fee_type, year, amount, payer_kind)
  select id, '92', 'subscription', 2026, 1000, 'O' from people where full_name = 'Neighbour';
-- active rwa registrations for both 91A payers
insert into rwa_memberships (person_id, house_no, type, registered_on)
  select id, '91A', case full_name when 'Seed Owner' then 'LM' else 'AM' end::rwa_membership_type, '2026-01-01'
  from people where full_name in ('Seed Owner','C Two');
select record_payment((select id from people where full_name = 'Seed Owner'), 1000, 'upi', current_date, 'RWA-91A-O-2026', 'R-363');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select 'charges visible to resident (expect 0)', count(*) from fee_charges;
select 'my fees', * from my_fee_status();
-- subscription tab read functions: resident c1
do $$ begin
  assert can_view_house_fees('91A'), 'c1 can view own door fees';
  assert not can_view_house_fees('92'), 'c1 cannot view another door fees';
  assert (select count(*) from household_fees('91A')) = 2, 'household_fees 91A has 2 rows';
  assert (select paid and paid_amount = 1000 from household_fees('91A') where full_name = 'Seed Owner'), 'Seed Owner paid 1000';
  assert (select not paid from household_fees('91A') where full_name = 'C Two'), 'C Two unpaid';
  assert (select receipt_no = 'R-363' and paid_on = current_date from household_fees('91A') where full_name = 'Seed Owner'), 'c1 sees receipt and date on paid row';
  assert (select receipt_no is null and paid_on is null from household_fees('91A') where full_name = 'C Two'), 'c1 sees no receipt on unpaid row';
  assert (select count(*) from household_fees('92')) = 0, 'household_fees 92 empty for c1';
  assert fees_recorded_until() = current_date, 'c1 sees recorded-until date';
end $$;
-- I1: C Two's registration ends (tenant left); the next resident at the door must not see their unpaid year
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
update rwa_memberships set ended_on = current_date
  where person_id = (select id from people where full_name = 'C Two');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
do $$ begin
  assert (select count(*) from household_fees('91A')) = 1, 'c1 sees only the active member row after tenant exit';
  assert (select full_name from household_fees('91A')) = 'Seed Owner', 'c1 sees the active member';
  assert (select count(*) from household_fees('92')) = 0, 'household_fees 92 still empty for c1';
end $$;
-- admin
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin
  assert can_view_house_fees('92'), 'admin can view any door fees';
  assert (select count(*) from household_fees('91A')) = 2, 'admin sees both 91A rows even after membership ended';
  assert (select payer_kind from household_fees('91A') where full_name = 'Seed Owner') = 'O', 'Seed Owner payer_kind O';
  assert (select payer_kind from household_fees('91A') where full_name = 'C Two') = 'T', 'C Two payer_kind T';
  assert (select receipt_no = 'R-363' and paid_on = current_date from household_fees('91A') where full_name = 'Seed Owner'), 'admin sees receipt and date on paid row';
  assert (select receipt_no is null and paid_on is null from household_fees('91A') where full_name = 'C Two'), 'admin sees no receipt on unpaid row';
  assert (select count(*) from household_fees('92')) = 1, 'admin sees door 92 charge';
end $$;
-- dashboard functions: admin-only aggregates, nothing for a resident, not callable by anon
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
do $$ begin
  assert (select count(*) from dashboard_overview()) = 0, 'c1 gets no dashboard_overview rows';
  assert (select count(*) from dashboard_collections()) = 0, 'c1 gets no dashboard_collections rows';
  assert (select count(*) from dashboard_overdue_doors()) = 0, 'c1 gets no dashboard_overdue_doors rows';
  assert (select count(*) from dashboard_headline()) = 0, 'c1 gets no dashboard_headline rows';
  assert (select count(*) from reminders_last()) = 0, 'c1 gets no reminders_last rows';
  assert not has_function_privilege('anon', 'reminders_last()'::regprocedure, 'execute'), 'anon no reminders_last';
  assert not has_function_privilege('anon', 'log_reminder(text,text)'::regprocedure, 'execute'), 'anon no log_reminder';
  assert not has_function_privilege('anon', 'dashboard_overview()'::regprocedure, 'execute'), 'anon no dashboard_overview';
  assert not has_function_privilege('anon', 'dashboard_collections()'::regprocedure, 'execute'), 'anon no dashboard_collections';
  assert not has_function_privilege('anon', 'dashboard_overdue_doors(int,int,int)'::regprocedure, 'execute'), 'anon no dashboard_overdue_doors';
  assert not has_function_privilege('anon', 'dashboard_headline()'::regprocedure, 'execute'), 'anon no dashboard_headline';
end $$;
-- outsider e1
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select 'outsider directory (expect 0)', count(*) from directory();
select 'outsider people (expect 0)', count(*) from people;
do $$ begin
  assert not can_view_house_fees('91A'), 'outsider cannot view fees';
  assert (select count(*) from household_fees('91A')) = 0, 'outsider household_fees empty';
  assert fees_recorded_until() is null, 'outsider fees_recorded_until null';
  assert not has_function_privilege('anon', 'household_fees(text)', 'execute'), 'anon no household_fees';
  assert not has_function_privilege('anon', 'can_view_house_fees(text)', 'execute'), 'anon no can_view_house_fees';
  assert not has_function_privilege('anon', 'fees_recorded_until()', 'execute'), 'anon no fees_recorded_until';
end $$;
-- unlinked user (no people row): sees nothing personal; record what the open-read tables show
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select 'unlinked people (expect 0)', count(*) from people;
select 'unlinked house_claims (expect 0)', count(*) from house_claims;
select 'unlinked fee_charges (expect 0)', count(*) from fee_charges;
select 'unlinked payments (expect 0)', count(*) from payments;
select 'unlinked reminder_log (expect 0)', count(*) from reminder_log;
select 'unlinked donations (expect 0)', count(*) from donations;
do $$ begin
  assert not has_table_privilege('anon', 'donations', 'select,insert,update,delete'), 'anon has no table privilege on donations';
  assert not has_table_privilege('authenticated', 'donations', 'insert,update,delete'), 'authenticated cannot write donations directly';
  assert not has_table_privilege('anon', 'household_change_requests', 'select,insert,update,delete'), 'anon has no table privilege on household_change_requests';
  assert not has_table_privilege('authenticated', 'household_change_requests', 'insert,update,delete'), 'authenticated cannot write household_change_requests directly';
  assert (select count(*) from donations) = 0, 'unlinked user reads no donations';
  assert not has_function_privilege('anon', 'record_donation(uuid,text,int,payment_method,date,text,text,text,text,uuid)', 'execute'), 'anon cannot call record_donation';
  assert not has_function_privilege('anon', 'reverse_donation(uuid,text)', 'execute'), 'anon cannot call reverse_donation';
  assert not has_table_privilege('anon', 'expenses', 'select,insert,update,delete'), 'anon has no table privilege on expenses';
  assert not has_table_privilege('authenticated', 'expenses', 'insert,update,delete'), 'authenticated cannot write expenses directly';
  assert (select count(*) from expenses) = 0, 'unlinked user reads no expenses';
  assert not has_table_privilege('anon', 'expense_reimbursements', 'select,insert,update,delete'), 'anon has no table privilege on expense_reimbursements';
  assert not has_table_privilege('authenticated', 'expense_reimbursements', 'insert,update,delete'), 'authenticated cannot write expense_reimbursements directly';
  assert (select count(*) from expense_reimbursements) = 0, 'unlinked user reads no expense_reimbursements';
  assert not has_table_privilege('anon', 'cash_deposits', 'select,insert,update,delete'), 'anon has no table privilege on cash_deposits';
  assert not has_table_privilege('authenticated', 'cash_deposits', 'insert,update,delete'), 'authenticated cannot write cash_deposits directly';
  assert (select count(*) from cash_deposits) = 0, 'unlinked user reads no cash_deposits';
  assert not has_table_privilege('anon', 'fund_documents', 'select,insert,update,delete'), 'anon has no table privilege on fund_documents';
  assert not has_table_privilege('authenticated', 'fund_documents', 'insert,update,delete'), 'authenticated cannot write fund_documents directly';
  assert (select count(*) from fund_documents) = 0, 'unlinked user reads no fund_documents';
  assert not has_function_privilege('anon', 'event_funds_summary()', 'execute'), 'anon cannot call event_funds_summary';
  assert not has_function_privilege('anon', 'record_expense(uuid,int,date,text,text,text,payment_method,text,text,text,text,boolean)', 'execute'), 'anon cannot call record_expense';
  assert not has_function_privilege('authenticated', 'fund_collected(uuid)', 'execute'), 'signed-in users cannot call the fund helpers';
  assert not has_function_privilege('anon', 'household_donations(text)', 'execute'), 'anon cannot call household_donations';
  assert not has_function_privilege('anon', 'dashboard_donations()', 'execute'), 'anon cannot call dashboard_donations';
  assert not has_table_privilege('anon', 'payment_claims', 'select,insert,update,delete'), 'anon has no table privilege on payment_claims';
  assert not has_table_privilege('authenticated', 'payment_claims', 'insert,update,delete'), 'authenticated cannot write payment_claims directly';
  assert (select count(*) from payment_claims) = 0, 'unlinked user reads no payment claims';
  assert not has_function_privilege('anon', 'submit_payment_claim(uuid,int,text,date)', 'execute'), 'anon cannot call submit_payment_claim';
  assert not has_function_privilege('anon', 'confirm_payment_claim(uuid,int,date)', 'execute'), 'anon cannot call confirm_payment_claim';
  assert not has_function_privilege('anon', 'reject_payment_claim(uuid,text)', 'execute'), 'anon cannot call reject_payment_claim';
  assert not has_function_privilege('anon', 'household_payment_claims(text)', 'execute'), 'anon cannot call household_payment_claims';
  assert not has_function_privilege('anon', 'admin_payment_claims()', 'execute'), 'anon cannot call admin_payment_claims';
end $$;
do $$ begin
  assert not has_table_privilege('anon', 'event_variables', 'select,insert,update,delete'), 'anon has no table privilege on event_variables';
  assert not has_table_privilege('authenticated', 'event_variables', 'insert,update,delete'), 'authenticated cannot write event_variables directly';
  assert (select count(*) from event_variables) = 0, 'unlinked user reads no event_variables';
  assert not has_table_privilege('anon', 'event_budget_lines', 'select,insert,update,delete'), 'anon has no table privilege on event_budget_lines';
  assert not has_table_privilege('authenticated', 'event_budget_lines', 'insert,update,delete'), 'authenticated cannot write event_budget_lines directly';
  assert (select count(*) from event_budget_lines) = 0, 'unlinked user reads no event_budget_lines';
  assert not has_function_privilege('anon', 'save_budget_line(uuid,uuid,text,text,numeric,uuid,int,text)', 'execute'), 'anon cannot call save_budget_line';
  assert not has_function_privilege('anon', 'save_event_variable(uuid,uuid,text,numeric)', 'execute'), 'anon cannot call save_event_variable';
  assert not has_function_privilege('anon', 'copy_event_budget(uuid,uuid,boolean)', 'execute'), 'anon cannot call copy_event_budget';
end $$;
do $$ begin
  assert not has_function_privilege('anon', 'event_fund_overview()', 'execute'), 'anon cannot call event_fund_overview';
  assert not has_function_privilege('anon', 'donor_insights(uuid)', 'execute'), 'anon cannot call donor_insights';
  assert not has_function_privilege('anon', 'donor_list(text,uuid)', 'execute'), 'anon cannot call donor_list';
  assert not has_function_privilege('anon', 'never_donated_doors()', 'execute'), 'anon cannot call never_donated_doors';
  assert not has_function_privilege('anon', 'event_budget(uuid)', 'execute'), 'anon cannot call event_budget';
  assert not has_function_privilege('authenticated', 'donor_rows(uuid)', 'execute'), 'signed-in users cannot call donor_rows';
end $$;
do $$ begin
  assert not has_function_privilege('anon', 'reminder_worklist(int,int)', 'execute'), 'anon cannot call reminder_worklist';
  assert not has_function_privilege('anon', 'reminder_log_entries(int)', 'execute'), 'anon cannot call reminder_log_entries';
end $$;
select 'unlinked business_listings (expect 0)', count(*) from business_listings;
select 'anon execute on listing functions (expect f)', has_function_privilege('anon', 'set_listing_status(uuid,text)', 'execute') or has_function_privilege('anon', 'pending_listings()', 'execute') or has_function_privilege('anon', 'save_listing(uuid,uuid,text,text,text,text,text,text,text,text)', 'execute');
select 'anon execute on category functions (expect f)', has_function_privilege('anon', 'list_categories()', 'execute') or has_function_privilege('anon', 'add_category(text)', 'execute');
select 'unlinked listing_categories (expect 0)', count(*) from listing_categories;
select 'public_door_numbers returns door numbers only (expect SETOF text)', pg_get_function_result('public_door_numbers'::regproc);
select 'unlinked household_memberships (expect 0)', count(*) from household_memberships;
select 'unlinked person_phones (expect 0)', count(*) from person_phones;
select 'unlinked person_identifiers (expect 0)', count(*) from person_identifiers;
select 'unlinked houses (expect 0)', count(*) from houses;
select 'unlinked committee_roles (expect 0)', count(*) from committee_roles;
select 'unlinked admin_grants (expect 0)', count(*) from admin_grants;
do $$ begin
  assert (select count(*) from houses) = 0, 'unlinked user reads no houses';
  assert (select count(*) from committee_roles) = 0, 'unlinked user reads no committee_roles';
  assert (select count(*) from admin_grants) = 0, 'unlinked user reads no admin_grants';
end $$;
-- a verified resident (c1, 91A) sees only their own house row and still sees the committee
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
do $$ begin
  assert (select array_agg(house_no) from houses) = array['91A'], 'verified resident reads only their own house';
  assert (select count(*) from committee_roles) = 1, 'verified resident reads the committee';
  assert (select count(*) from admin_grants) = 0, 'verified resident reads no admin_grants';
end $$;
select 'unlinked notices (verified residents only)', count(*) from notices;
select 'unlinked office_bearers/events/audit_reports (expect 0)', (select count(*) from office_bearers) + (select count(*) from events) + (select count(*) from audit_reports);
do $$ begin
  assert (select count(*) from instagram_posts) = 0 and (select count(*) from instagram_account) = 0, 'unlinked user reads no instagram rows';
end $$;
reset role;
select 'audit entries', count(*) from audit_log;
-- audit rows are bounded (run as the owner: users cannot call log_action at all)
select log_action(repeat('a', 500), repeat('t', 500), repeat('i', 500), jsonb_build_object('junk', (select string_agg(md5(g::text), '') from generate_series(1, 2000) g)));
do $$ begin
  assert exists (select 1 from audit_log where length(action) = 64 and length(target_table) = 64 and length(target_id) = 64 and detail = '{"truncated": true}'::jsonb), 'audit row is capped';
  assert not has_function_privilege('authenticated', 'log_action(text,text,text,jsonb)', 'execute'), 'users cannot write audit rows';
end $$;
