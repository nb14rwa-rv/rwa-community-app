-- Subscription tab: show the manual receipt number(s) and payment date on paid lines.
-- A function's return columns cannot change with create or replace, so drop and recreate
-- (same body, security properties and filters as 20261211160102, plus receipt_no and paid_on).

drop function if exists household_fees(text);

create function household_fees(p_house_no text)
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
    and (is_admin() or exists (select 1 from rwa_memberships m
                               where m.person_id = fc.person_id and m.house_no = p_house_no and m.ended_on is null))
  group by p.id, p.full_name, fc.id, fc.fee_type, fc.year, fc.amount, fc.payer_kind, fc.house_no
  order by p.full_name, fc.year desc;
$$;

revoke execute on function household_fees(text) from public, anon;
grant execute on function household_fees(text) to authenticated;
