-- "I've paid" payment claims (design: docs/superpowers/specs/2026-12-18-payment-claims-design.md).
-- A resident tells the app they paid by UPI; an admin confirms (which records the payment through
-- record_payment) or rejects. A claim never changes dues by itself. Rows are never deleted.

create table payment_claims (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references people,                -- whose fees the payment is for
  claimed_by uuid not null references auth.users,
  amount int not null check (amount > 0),
  upi_ref text not null check (btrim(upi_ref) <> ''),
  paid_on date not null,
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'rejected')),
  reject_reason text,
  payment_batch_id uuid,                                    -- the recorded payment, once confirmed
  created_at timestamptz not null default now(),
  decided_by uuid references auth.users,
  decided_at timestamptz
);
create index payment_claims_person on payment_claims (person_id, status);

alter table payment_claims enable row level security;
create policy payment_claims_admin_read on payment_claims for select to authenticated using (is_admin());
grant select on payment_claims to authenticated;           -- writes only through the functions below

-- ---------------------------------------------------------------- submit_payment_claim
create or replace function submit_payment_claim(p_person_id uuid, p_amount int, p_upi_ref text, p_paid_on date)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_ref text := btrim(p_upi_ref);
  v_dues int;
  v_pending int;
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'not allowed: sign in first'; end if;
  if not (is_admin() or exists (
        select 1 from fee_charges fc
         where fc.person_id = p_person_id and fc.house_no in (select my_house_nos()))) then
    raise exception 'not allowed: this person is not in your household';
  end if;
  if p_amount is null or p_amount <= 0 then raise exception 'amount must be more than zero'; end if;
  if p_paid_on is null or p_paid_on > current_date then raise exception 'payment date cannot be in the future'; end if;
  if v_ref is null or length(regexp_replace(v_ref, '[^A-Za-z0-9]', '', 'g')) < 6 then
    raise exception 'enter the transaction reference from your payment app (at least 6 letters or digits)';
  end if;

  perform 1 from people where id = p_person_id for update;   -- serialises claims and payments for one person
  if not found then raise exception 'person not found'; end if;
  perform pg_advisory_xact_lock(hashtext('claim|' || lower(v_ref)));

  if exists (select 1 from payments o
              where o.reverses_payment_id is null and o.amount > 0 and lower(o.reference) = lower(v_ref)
                and not exists (select 1 from payments r where r.reverses_payment_id = o.id))
     or exists (select 1 from donations d
                 where d.reverses_donation_id is null and d.amount > 0 and lower(d.reference) = lower(v_ref)
                   and not exists (select 1 from donations r where r.reverses_donation_id = d.id))
     or exists (select 1 from payment_claims c where c.status = 'pending' and lower(c.upi_ref) = lower(v_ref)) then
    raise exception 'this reference is already recorded or claimed';
  end if;

  select coalesce(sum(fc.amount - paid.s), 0) into v_dues
    from fee_charges fc
    cross join lateral (select coalesce(sum(amount), 0)::int as s from payments where charge_id = fc.id) paid
   where fc.person_id = p_person_id and fc.amount - paid.s > 0;
  select coalesce(sum(amount), 0) into v_pending
    from payment_claims where person_id = p_person_id and status = 'pending';
  if p_amount > v_dues - v_pending then
    raise exception 'amount is more than the unclaimed dues (Rs %)', greatest(v_dues - v_pending, 0);
  end if;

  insert into payment_claims (person_id, claimed_by, amount, upi_ref, paid_on)
  values (p_person_id, auth.uid(), p_amount, v_ref, p_paid_on)
  returning id into v_id;

  perform log_action('payment_claim_submitted', 'payment_claims', v_id::text,
                     jsonb_build_object('person_id', p_person_id, 'amount', p_amount, 'reference', v_ref, 'paid_on', p_paid_on));
  return v_id;
end $$;

-- ---------------------------------------------------------------- confirm_payment_claim
-- Records the payment through record_payment (same checks, same allocation) and marks the claim, atomically.
create or replace function confirm_payment_claim(p_claim_id uuid, p_amount int, p_paid_on date)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_claim payment_claims;
  v_batch uuid;
begin
  if not is_admin() then raise exception 'not allowed: admins only'; end if;
  select * into v_claim from payment_claims where id = p_claim_id for update;
  if not found then raise exception 'claim not found'; end if;
  if v_claim.status <> 'pending' then raise exception 'this claim is already decided'; end if;

  v_batch := record_payment(v_claim.person_id, p_amount, 'upi', p_paid_on, v_claim.upi_ref);

  update payment_claims
     set status = 'confirmed', payment_batch_id = v_batch, decided_by = auth.uid(), decided_at = now()
   where id = p_claim_id;
  perform log_action('payment_claim_confirmed', 'payment_claims', p_claim_id::text,
                     jsonb_build_object('person_id', v_claim.person_id, 'amount', p_amount, 'batch_id', v_batch));
  return v_batch;
end $$;

-- ---------------------------------------------------------------- reject_payment_claim
create or replace function reject_payment_claim(p_claim_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_reason text := nullif(btrim(p_reason), '');
  v_status text;
begin
  if not is_admin() then raise exception 'not allowed: admins only'; end if;
  if v_reason is null then raise exception 'a reason is required'; end if;
  select status into v_status from payment_claims where id = p_claim_id for update;
  if not found then raise exception 'claim not found'; end if;
  if v_status <> 'pending' then raise exception 'this claim is already decided'; end if;

  update payment_claims
     set status = 'rejected', reject_reason = v_reason, decided_by = auth.uid(), decided_at = now()
   where id = p_claim_id;
  perform log_action('payment_claim_rejected', 'payment_claims', p_claim_id::text,
                     jsonb_build_object('reason', v_reason));
end $$;

-- ---------------------------------------------------------------- household_payment_claims
-- A household's pending claims, plus each person's newest claim when it was rejected and nothing is pending.
create or replace function household_payment_claims(p_house_no text)
returns table (id uuid, person_id uuid, amount int, upi_ref text, paid_on date, status text,
               reject_reason text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select c.id, c.person_id, c.amount, c.upi_ref, c.paid_on, c.status, c.reject_reason, c.created_at
    from payment_claims c
   where can_view_house_fees(p_house_no)
     and exists (select 1 from fee_charges fc where fc.person_id = c.person_id and fc.house_no = p_house_no)
     and (c.status = 'pending'
          or (c.status = 'rejected'
              and not exists (select 1 from payment_claims n where n.person_id = c.person_id and n.status = 'pending')
              and c.id = (select r.id from payment_claims r where r.person_id = c.person_id
                           order by r.created_at desc, r.id desc limit 1)))
   order by c.created_at;
$$;

-- ---------------------------------------------------------------- admin_payment_claims
create or replace function admin_payment_claims()
returns table (id uuid, person_id uuid, full_name text, house_no text, payer_kind text, amount int,
               upi_ref text, paid_on date, created_at timestamptz, dues int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not allowed: admins only'; end if;
  return query
  select c.id, c.person_id, p.full_name,
         (select fc.house_no from fee_charges fc where fc.person_id = c.person_id order by fc.year desc limit 1),
         (select fc.payer_kind from fee_charges fc where fc.person_id = c.person_id order by fc.year desc limit 1),
         c.amount, c.upi_ref, c.paid_on, c.created_at,
         (select coalesce(sum(fc.amount - paid.s), 0)::int
            from fee_charges fc
            cross join lateral (select coalesce(sum(x.amount), 0)::int as s from payments x where x.charge_id = fc.id) paid
           where fc.person_id = c.person_id and fc.amount - paid.s > 0)
    from payment_claims c
    join people p on p.id = c.person_id
   where c.status = 'pending'
   order by c.created_at;
end $$;

-- ---------------------------------------------------------------- grants
revoke execute on function submit_payment_claim(uuid, int, text, date) from public, anon;
revoke execute on function confirm_payment_claim(uuid, int, date) from public, anon;
revoke execute on function reject_payment_claim(uuid, text) from public, anon;
revoke execute on function household_payment_claims(text) from public, anon;
revoke execute on function admin_payment_claims() from public, anon;
grant execute on function submit_payment_claim(uuid, int, text, date) to authenticated;
grant execute on function confirm_payment_claim(uuid, int, date) to authenticated;
grant execute on function reject_payment_claim(uuid, text) to authenticated;
grant execute on function household_payment_claims(text) to authenticated;
grant execute on function admin_payment_claims() to authenticated;
