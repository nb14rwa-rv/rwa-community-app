-- household_cards() gains sub_status: 'paid' | 'unpaid' | 'none' for the current financial year's subscription.
-- No amounts leave this function. Spec: docs/superpowers/specs/2026-12-15-subscription-badges-design.md
--   * Only subscription charges for current_fy() count, for people with an active rwa_membership at that door or
--     none yet (a new member is only given a membership row once they pay); an ended membership is ignored.
--   * paid = every such charge is covered by its payments (reversals are negative rows, so they un-pay);
--     unpaid = any is not; none = the door has no such charge.
-- Everything else is unchanged from 20261211120417_home_page_functions.sql.

create index if not exists payments_charge_id_idx on payments (charge_id);
create index if not exists fee_charges_house_no_idx on fee_charges (house_no);

drop function if exists household_cards();

create function household_cards()
returns table (house_no text, main_road text, cross_road text, head_name text, listed boolean,
               names text[], phones text[], sub_status text)
language sql stable security definer set search_path = public as $$
  with v as (select is_admin() as adm)
  select h.house_no, h.main_road, h.cross_road,
    (select p.full_name
       from house_heads hh join people p on p.id = hh.person_id
       where hh.house_no = h.house_no and hh.confirmed and (v.adm or not p.hidden_from_directory)),
    exists (select 1 from house_heads hh where hh.house_no = h.house_no and hh.confirmed)
      or exists (select 1 from people p where p.house_no = h.house_no and p.confirmed)
      or exists (select 1 from rwa_memberships m where m.house_no = h.house_no)
      or (v.adm and exists (select 1 from people p where p.house_no = h.house_no)),
    array(select p.full_name from people p
       where p.house_no = h.house_no and (v.adm or (p.confirmed and not p.hidden_from_directory))
       order by p.full_name),
    array(select u.n from (
        select p.phone as n from people p
          where p.house_no = h.house_no and p.phone is not null
            and (v.adm or (p.confirmed and not p.hidden_from_directory and p.show_phone))
        union
        select pp.number from person_phones pp join people p on p.id = pp.person_id
          where p.house_no = h.house_no
            and (v.adm or (p.confirmed and not p.hidden_from_directory and pp.show_in_directory))
      ) u order by u.n),
    (select case when count(*) = 0 then 'none'
                 when bool_and(c.paid) then 'paid'
                 else 'unpaid' end
       from (select coalesce((select sum(pay.amount) from payments pay where pay.charge_id = fc.id), 0) >= fc.amount as paid
               from fee_charges fc
              where fc.house_no = h.house_no and fc.fee_type = 'subscription' and fc.year = current_fy()
                and (exists (select 1 from rwa_memberships m
                              where m.person_id = fc.person_id and m.house_no = h.house_no and m.ended_on is null)
                     or not exists (select 1 from rwa_memberships m
                                     where m.person_id = fc.person_id and m.house_no = h.house_no))) c)
  from houses h cross join v
  where is_verified_resident() or v.adm
  order by h.house_no;
$$;

revoke execute on function household_cards() from public, anon;
grant execute on function household_cards() to authenticated;
