-- Donations: gifts to the association apart from fees. Spec: docs/superpowers/specs/2026-12-17-donations-design.md
-- A separate append-only table (never a fee charge), so subscription badges, dues and the dashboard's fee
-- figures are untouched. Written only through record_donation / reverse_donation (admins); a household reads its
-- own door through household_donations; admins see a financial-year total through dashboard_donations.
-- record_payment is re-created with one change: its duplicate reference/receipt check also looks at donations.

create table donations (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null,                                   -- rows of one recording event
  person_id uuid references people,                         -- null for someone outside the roll
  house_no text,                                            -- the person's door when linked
  donor_name text not null check (btrim(donor_name) <> ''),
  amount int not null,                                      -- whole rupees; negative on a reversal
  method payment_method not null,
  reference text,
  receipt_no text,
  received_by_name text,
  paid_on date not null,
  purpose text check (char_length(purpose) <= 120),
  note text,                                                -- the reason, on a reversal row
  recorded_by uuid references auth.users,
  reverses_donation_id uuid unique references donations,
  created_at timestamptz not null default now(),
  check ((reverses_donation_id is null and amount > 0) or (reverses_donation_id is not null and amount < 0))
);
create index donations_batch on donations (batch_id);
create index donations_house on donations (house_no);

alter table donations enable row level security;
create policy donations_read on donations for select to authenticated using (is_admin() or is_auditor());
grant select on donations to authenticated;

-- ---------------------------------------------------------------- record_donation
create or replace function record_donation(
  p_person_id uuid, p_donor_name text, p_amount int, p_method payment_method, p_paid_on date,
  p_reference text default null, p_receipt_no text default null, p_received_by text default null,
  p_purpose text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_name text := nullif(btrim(p_donor_name), '');
  v_ref text := nullif(btrim(p_reference), '');
  v_rcpt text := nullif(btrim(p_receipt_no), '');
  v_by text := nullif(btrim(p_received_by), '');
  v_purpose text := nullif(btrim(p_purpose), '');
  v_batch uuid := gen_random_uuid();
  v_person people;
begin
  if not is_admin() then raise exception 'not allowed: admins only'; end if;
  if p_person_id is not null and v_name is not null then raise exception 'give either a resident or a donor name, not both'; end if;
  if p_person_id is null and v_name is null then raise exception 'a donor name is required'; end if;
  if p_method not in ('upi', 'bank_transfer', 'cash') then raise exception 'choose UPI, bank transfer or cash'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'amount must be more than zero'; end if;
  if p_paid_on is null or p_paid_on > current_date then raise exception 'payment date cannot be in the future'; end if;
  if p_method in ('upi', 'bank_transfer') and v_ref is null then raise exception 'bank reference is required'; end if;
  if p_method = 'cash' and (v_rcpt is null or v_by is null) then
    raise exception 'receipt number and received-by name are required for cash';
  end if;
  if char_length(v_purpose) > 120 then raise exception 'purpose is too long (120 characters at most)'; end if;

  if p_person_id is not null then
    select * into v_person from people where id = p_person_id;
    if not found then raise exception 'person not found'; end if;
    v_name := v_person.full_name;
  end if;

  -- The same bank reference (or cash receipt number) cannot be recorded twice, as a payment or a donation, unless reversed.
  perform pg_advisory_xact_lock(hashtext(p_method::text || '|' || coalesce(v_ref, v_rcpt)));
  if exists (
    select 1 from payments o
     where o.reverses_payment_id is null and o.amount > 0 and o.method = p_method
       and (case when p_method = 'cash' then o.receipt_no = v_rcpt else o.reference = v_ref end)
       and not exists (select 1 from payments r where r.reverses_payment_id = o.id)
  ) or exists (
    select 1 from donations d
     where d.reverses_donation_id is null and d.amount > 0 and d.method = p_method
       and (case when p_method = 'cash' then d.receipt_no = v_rcpt else d.reference = v_ref end)
       and not exists (select 1 from donations r where r.reverses_donation_id = d.id)
  ) then raise exception 'this reference or receipt number is already recorded'; end if;

  insert into donations (batch_id, person_id, house_no, donor_name, amount, method, reference, receipt_no,
                         received_by_name, paid_on, purpose, recorded_by)
  values (v_batch, p_person_id, v_person.house_no, v_name, p_amount, p_method, v_ref, v_rcpt, v_by,
          p_paid_on, v_purpose, auth.uid());

  perform log_action('donation_recorded', 'donations', v_batch::text,
                     jsonb_build_object('person_id', p_person_id, 'donor_name', v_name, 'amount', p_amount,
                                        'method', p_method, 'reference', v_ref, 'receipt_no', v_rcpt,
                                        'received_by', v_by, 'paid_on', p_paid_on, 'purpose', v_purpose));
  return v_batch;
end $$;

-- ---------------------------------------------------------------- reverse_donation
create or replace function reverse_donation(p_batch_id uuid, p_reason text)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_reason text := nullif(btrim(p_reason), '');
  v_new uuid := gen_random_uuid();
  v_n int;
begin
  if not is_admin() then raise exception 'not allowed: admins only'; end if;
  if v_reason is null then raise exception 'a reason is required'; end if;

  insert into donations (batch_id, person_id, house_no, donor_name, amount, method, reference, receipt_no,
                         received_by_name, paid_on, purpose, note, recorded_by, reverses_donation_id)
  select v_new, o.person_id, o.house_no, o.donor_name, -o.amount, o.method, o.reference, o.receipt_no,
         o.received_by_name, o.paid_on, o.purpose, v_reason, auth.uid(), o.id
    from donations o
   where o.batch_id = p_batch_id and o.reverses_donation_id is null and o.amount > 0
     and not exists (select 1 from donations r where r.reverses_donation_id = o.id);
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'nothing to reverse for this donation'; end if;

  perform log_action('donation_reversed', 'donations', p_batch_id::text,
                     jsonb_build_object('reason', v_reason, 'rows', v_n, 'reversal_batch', v_new));
  return v_n;
end $$;

-- ---------------------------------------------------------------- household_donations
create or replace function household_donations(p_house_no text)
returns table (batch_id uuid, donor_name text, amount int, method text, paid_on date, purpose text, reversed boolean)
language sql stable security definer set search_path = public as $$
  select d.batch_id, d.donor_name, d.amount, d.method::text, d.paid_on, d.purpose,
         exists (select 1 from donations r where r.reverses_donation_id = d.id)
    from donations d
   where can_view_house_fees(p_house_no) and d.house_no = p_house_no
     and d.reverses_donation_id is null
   order by d.paid_on desc, d.created_at desc;
$$;

-- ---------------------------------------------------------------- dashboard_donations
create or replace function dashboard_donations()
returns table (fy int, total int, n int)
language sql stable security definer set search_path = public as $$
  select current_fy(),
         coalesce(sum(d.amount), 0)::int,
         (count(*) filter (where d.reverses_donation_id is null
                             and not exists (select 1 from donations r where r.reverses_donation_id = d.id)))::int
    from donations d
   where is_admin() and current_fy(d.paid_on) = current_fy()
  having is_admin();
$$;

-- ---------------------------------------------------------------- re-created: record_payment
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
  ) or exists (
    select 1 from donations d
     where d.reverses_donation_id is null and d.amount > 0 and d.method = p_method
       and (case when p_method = 'cash' then d.receipt_no = v_rcpt else d.reference = v_ref end)
       and not exists (select 1 from donations r where r.reverses_donation_id = d.id)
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

-- ---------------------------------------------------------------- grants
revoke execute on function record_payment(uuid, int, payment_method, date, text, text, text) from public, anon;
grant execute on function record_payment(uuid, int, payment_method, date, text, text, text) to authenticated;
revoke execute on function record_donation(uuid, text, int, payment_method, date, text, text, text, text) from public, anon;
grant execute on function record_donation(uuid, text, int, payment_method, date, text, text, text, text) to authenticated;
revoke execute on function reverse_donation(uuid, text) from public, anon;
grant execute on function reverse_donation(uuid, text) to authenticated;
revoke execute on function household_donations(text) from public, anon;
grant execute on function household_donations(text) to authenticated;
revoke execute on function dashboard_donations() from public, anon;
grant execute on function dashboard_donations() to authenticated;
