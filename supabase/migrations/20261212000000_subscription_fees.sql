-- Subscription tab: legacy receipt payments, payer kind on charges, receipt number/date on payments,
-- and read functions so a household sees its own paid/unpaid status (never amounts of other doors).

alter type payment_method add value if not exists 'legacy_receipt';

alter table fee_charges add column if not exists payer_kind text check (payer_kind in ('O', 'T'));
alter table payments add column if not exists receipt_no text;
alter table payments add column if not exists receipt_date date;

create or replace function can_view_house_fees(p_house_no text) returns boolean
language sql stable security definer set search_path = public as $$
  select is_admin() or p_house_no in (select my_house_nos());
$$;

create or replace function household_fees(p_house_no text)
returns table (person_id uuid, full_name text, fee_type fee_type, year int, amount int,
               paid_amount int, paid boolean, payer_kind text, house_no text)
language sql stable security definer set search_path = public as $$
  select p.id, p.full_name, fc.fee_type, fc.year, fc.amount,
         coalesce(sum(pay.amount), 0)::int,
         coalesce(sum(pay.amount), 0) >= fc.amount,
         fc.payer_kind, fc.house_no
  from fee_charges fc
  join people p on p.id = fc.person_id
  left join payments pay on pay.charge_id = fc.id
  where can_view_house_fees(p_house_no) and fc.house_no = p_house_no
    and (is_admin() or exists (select 1 from rwa_memberships m
                               where m.person_id = fc.person_id and m.house_no = p_house_no and m.ended_on is null))
  group by p.id, p.full_name, fc.id, fc.fee_type, fc.year, fc.amount, fc.payer_kind, fc.house_no
  order by p.full_name, fc.year desc;
$$;

create or replace function fees_recorded_until() returns date
language sql stable security definer set search_path = public as $$
  select (select max(pay.paid_on) from payments pay)
  where is_admin() or is_verified_resident();
$$;

revoke execute on function can_view_house_fees(text), household_fees(text), fees_recorded_until() from public, anon;
grant execute on function can_view_house_fees(text), household_fees(text), fees_recorded_until() to authenticated;
