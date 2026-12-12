-- Record payments in the app (UPI, bank transfer, cash), append-only with reversals, and add new members.
-- Design: docs/superpowers/specs/2026-12-12-record-payments-and-new-members-design.md
-- Writes to payments go only through the functions below. Historic imports run as the table owner and are unaffected.

-- ---------------------------------------------------------------- payments columns and checks
alter table payments add column if not exists received_by_name text;       -- cash: who took the money
alter table payments add column if not exists batch_id uuid;               -- rows of one payment event
alter table payments add column if not exists reverses_payment_id uuid references payments;
alter table payments add column if not exists note text;                   -- reversal reason

-- The old rules (cash needs a photo; amount > 0) are replaced.
do $$
declare c record;
begin
  for c in select conname from pg_constraint
            where conrelid = 'payments'::regclass and contype = 'c'
              and (pg_get_constraintdef(oid) ilike '%receipt_photo_path%' or pg_get_constraintdef(oid) ilike '%amount > 0%')
  loop
    execute format('alter table payments drop constraint %I', c.conname);
  end loop;
end $$;

-- NOT VALID: applies to new rows only, so rows imported before this migration are never re-checked.
alter table payments add constraint payments_amount_rule
  check (amount <> 0 and (amount > 0 or reverses_payment_id is not null)) not valid;
alter table payments add constraint payments_mode_rule
  check (
    reverses_payment_id is not null
    or method = 'legacy_receipt'
    or (method in ('upi', 'bank_transfer') and nullif(btrim(reference), '') is not null)
    or (method = 'cash' and nullif(btrim(receipt_no), '') is not null and nullif(btrim(received_by_name), '') is not null)
  ) not valid;
create unique index if not exists payments_one_reversal on payments (reverses_payment_id) where reverses_payment_id is not null;
create index if not exists payments_batch on payments (batch_id) where batch_id is not null;

-- Append-only: no direct writes by any signed-in role. Admins and the auditor can still read.
drop policy if exists payments_admin on payments;
revoke insert, update, delete on payments from authenticated;

-- ---------------------------------------------------------------- helpers
create or replace function current_fy(p_on date default current_date) returns int
language sql immutable as $$
  select (extract(year from p_on) - case when extract(month from p_on) < 4 then 1 else 0 end)::int;
$$;

-- ---------------------------------------------------------------- record_payment
create or replace function record_payment(
  p_person_id uuid, p_amount int, p_method payment_method, p_paid_on date,
  p_reference text default null, p_receipt_no text default null, p_received_by text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_ref text := nullif(btrim(p_reference), '');
  v_rcpt text := nullif(btrim(p_receipt_no), '');
  v_by text := nullif(btrim(p_received_by), '');
  v_batch uuid := gen_random_uuid();
  v_left int := p_amount;
  v_total int;
  v_take int;
  v_charge record;
  v_n int := 0;
begin
  if not is_admin() then raise exception 'not allowed: admins only'; end if;
  if p_method not in ('upi', 'bank_transfer', 'cash') then raise exception 'choose UPI, bank transfer or cash'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'amount must be more than zero'; end if;
  if p_paid_on is null or p_paid_on > current_date then raise exception 'payment date cannot be in the future'; end if;
  if p_method in ('upi', 'bank_transfer') and v_ref is null then raise exception 'bank reference is required'; end if;
  if p_method = 'cash' and (v_rcpt is null or v_by is null) then
    raise exception 'receipt number and received-by name are required for cash';
  end if;

  perform 1 from people where id = p_person_id for update;          -- serialises payments for one person
  if not found then raise exception 'person not found'; end if;

  -- The same bank reference (or cash receipt number) cannot be recorded twice unless it was reversed.
  perform pg_advisory_xact_lock(hashtext(p_method::text || '|' || coalesce(v_ref, v_rcpt)));
  if exists (
    select 1 from payments o
     where o.reverses_payment_id is null and o.amount > 0 and o.method = p_method
       and (case when p_method = 'cash' then o.receipt_no = v_rcpt else o.reference = v_ref end)
       and not exists (select 1 from payments r where r.reverses_payment_id = o.id)
  ) then raise exception 'this reference or receipt number is already recorded'; end if;

  select coalesce(sum(fc.amount - paid.s), 0) into v_total
    from fee_charges fc
    cross join lateral (select coalesce(sum(amount), 0)::int as s from payments where charge_id = fc.id) paid
   where fc.person_id = p_person_id and fc.amount - paid.s > 0;
  if p_amount > v_total then
    raise exception 'amount is more than the dues (Rs %)', v_total;
  end if;

  for v_charge in
    select fc.id, fc.fee_type, fc.year, fc.house_no, fc.payer_kind, fc.amount, paid.s as paid
      from fee_charges fc
      cross join lateral (select coalesce(sum(amount), 0)::int as s from payments where charge_id = fc.id) paid
     where fc.person_id = p_person_id and fc.amount - paid.s > 0
     order by fc.year, (fc.fee_type <> 'membership'), fc.id
  loop
    exit when v_left <= 0;
    v_take := least(v_left, v_charge.amount - v_charge.paid);
    insert into payments (charge_id, amount, method, reference, receipt_no, received_by_name, paid_on, recorded_by, batch_id)
    values (v_charge.id, v_take, p_method, v_ref, v_rcpt, v_by, p_paid_on, auth.uid(), v_batch);
    v_left := v_left - v_take;
    v_n := v_n + 1;

    -- A fully paid membership fee (owner) makes them a life member; a tenant's first full subscription, a member.
    if v_take = v_charge.amount - v_charge.paid
       and not exists (select 1 from rwa_memberships m where m.person_id = p_person_id and m.ended_on is null)
       and ((v_charge.fee_type = 'membership')
            or (v_charge.fee_type = 'subscription' and v_charge.payer_kind = 'T')) then
      insert into rwa_memberships (person_id, house_no, type, registered_on)
      values (p_person_id, v_charge.house_no,
              case when v_charge.fee_type = 'membership' then 'LM' else 'AM' end::rwa_membership_type, p_paid_on);
    end if;
  end loop;

  perform log_action('payment_recorded', 'payments', v_batch::text,
                     jsonb_build_object('person_id', p_person_id, 'amount', p_amount, 'method', p_method,
                                        'reference', v_ref, 'receipt_no', v_rcpt, 'received_by', v_by,
                                        'paid_on', p_paid_on, 'rows', v_n));
  return v_batch;
end $$;

-- ---------------------------------------------------------------- reverse_payment
create or replace function reverse_payment(p_batch_id uuid, p_reason text)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_reason text := nullif(btrim(p_reason), '');
  v_new uuid := gen_random_uuid();
  v_n int;
begin
  if not is_admin() then raise exception 'not allowed: admins only'; end if;
  if v_reason is null then raise exception 'a reason is required'; end if;

  insert into payments (charge_id, amount, method, reference, receipt_no, received_by_name, paid_on,
                        recorded_by, batch_id, reverses_payment_id, note)
  select o.charge_id, -o.amount, o.method, o.reference, o.receipt_no, o.received_by_name, current_date,
         auth.uid(), v_new, o.id, v_reason
    from payments o
   where o.batch_id = p_batch_id and o.reverses_payment_id is null and o.amount > 0
     and not exists (select 1 from payments r where r.reverses_payment_id = o.id);
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'nothing to reverse for this payment'; end if;

  perform log_action('payment_reversed', 'payments', p_batch_id::text,
                     jsonb_build_object('reason', v_reason, 'rows', v_n, 'reversal_batch', v_new));
  return v_n;
end $$;

-- ---------------------------------------------------------------- admin_add_new_member
-- Owner: membership fee + this year's subscription. Tenant: subscription only. Rates from fee_rates.
-- Does not create the rwa_memberships row; that happens when the payment is recorded.
create or replace function admin_add_new_member(p_person_id uuid, p_role text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_person people;
  v_house text;
  v_fy int := current_fy();
  v_kind text;
  v_rate int;
begin
  if not is_admin() then raise exception 'not allowed: admins only'; end if;
  if p_role not in ('owner', 'tenant') then raise exception 'role must be owner or tenant'; end if;
  v_kind := case p_role when 'owner' then 'O' else 'T' end;

  select * into v_person from people where id = p_person_id for update;
  if not found then raise exception 'person not found'; end if;
  v_house := coalesce(v_person.house_no,
                      (select hm.house_no from household_memberships hm
                        where hm.person_id = p_person_id and hm.valid_to is null
                        order by hm.valid_from desc limit 1));
  if v_house is null then raise exception 'person has no house number'; end if;

  if exists (select 1 from rwa_memberships m where m.person_id = p_person_id and m.ended_on is null) then
    raise exception 'already a member';
  end if;
  if exists (select 1 from fee_charges fc where fc.person_id = p_person_id and fc.year = v_fy
                and fc.fee_type in ('membership', 'subscription')) then
    raise exception 'this person already has charges for %', v_fy;
  end if;

  if p_role = 'owner' then
    select amount into v_rate from fee_rates where fee_type = 'membership' and year = v_fy;
    if v_rate is null then raise exception 'no membership rate for %', v_fy; end if;
    insert into fee_charges (person_id, house_no, fee_type, year, amount, payer_kind)
    values (p_person_id, v_house, 'membership', v_fy, v_rate, v_kind);
  end if;

  select amount into v_rate from fee_rates where fee_type = 'subscription' and year = v_fy;
  if v_rate is null then raise exception 'no subscription rate for %', v_fy; end if;
  insert into fee_charges (person_id, house_no, fee_type, year, amount, payer_kind)
  values (p_person_id, v_house, 'subscription', v_fy, v_rate, v_kind);

  perform log_action('new_member_added', 'people', p_person_id::text,
                     jsonb_build_object('role', p_role, 'house_no', v_house, 'year', v_fy));
end $$;

-- ---------------------------------------------------------------- household_fees: show unpaid membership charges
-- Same as 20261211162935 except a person with an unpaid membership charge is also shown, so a new member sees it.
create or replace function household_fees(p_house_no text)
returns table (person_id uuid, full_name text, fee_type fee_type, year int, amount int,
               paid_amount int, paid boolean, payer_kind text, house_no text,
               receipt_no text, paid_on date)
language sql stable security definer set search_path = public as $$
  select p.id, p.full_name, fc.fee_type, fc.year, fc.amount,
         coalesce(sum(pay.amount), 0)::int,
         coalesce(sum(pay.amount), 0) >= fc.amount,
         fc.payer_kind, fc.house_no,
         string_agg(distinct pay.receipt_no, ', ') filter (where pay.receipt_no is not null),
         max(pay.paid_on)
  from fee_charges fc
  join people p on p.id = fc.person_id
  left join payments pay on pay.charge_id = fc.id
  where can_view_house_fees(p_house_no) and fc.house_no = p_house_no
    and (is_admin()
         or exists (select 1 from rwa_memberships m
                     where m.person_id = fc.person_id and m.house_no = p_house_no and m.ended_on is null)
         or exists (select 1 from fee_charges mc
                     where mc.person_id = fc.person_id and mc.house_no = p_house_no and mc.fee_type = 'membership'
                       and (select coalesce(sum(x.amount), 0) from payments x where x.charge_id = mc.id) < mc.amount))
  group by p.id, p.full_name, fc.id, fc.fee_type, fc.year, fc.amount, fc.payer_kind, fc.house_no
  order by p.full_name, fc.year desc;
$$;

-- ---------------------------------------------------------------- grants
revoke execute on function record_payment(uuid, int, payment_method, date, text, text, text) from public, anon;
revoke execute on function reverse_payment(uuid, text) from public, anon;
revoke execute on function admin_add_new_member(uuid, text) from public, anon;
revoke execute on function current_fy(date) from public, anon;
grant execute on function record_payment(uuid, int, payment_method, date, text, text, text) to authenticated;
grant execute on function reverse_payment(uuid, text) to authenticated;
grant execute on function admin_add_new_member(uuid, text) to authenticated;
grant execute on function current_fy(date) to authenticated;
