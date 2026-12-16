-- Residents no longer read other doors (spec: docs/superpowers/specs/2026-12-17-resident-home-design.md).
--   * household_cards(): admin only (was: any verified resident). Same columns as 20261215064637.
--   * household_detail(text): admin, or a member of that door (was: any verified resident, other doors included).
-- Apply together with the web change that moves the Households list to /households (admin-only).

create or replace function household_cards()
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
  where v.adm
  order by h.house_no;
$$;


create or replace function household_detail(p_house_no text)
returns table (person_id uuid, full_name text, is_head boolean, confirmed boolean, age int, gender text,
               relative_type text, relative_name text, phones text[])
language sql stable security definer set search_path = public as $$
  with v as (
    select is_admin() as adm,
           (p_house_no in (select my_house_nos())) as mem,
           (is_admin() or p_house_no in (select my_house_nos())) as ok
  )
  select p.id, p.full_name, (hh.person_id is not null), p.confirmed,
    case when v.adm or v.mem then p.age end,
    case when v.adm or v.mem then p.gender end,
    case when v.adm or v.mem then p.relative_type end,
    case when v.adm or v.mem then p.relative_name end,
    array(select u.n from (
        select p.phone as n where p.phone is not null and (v.adm or p.show_phone)
        union
        select pp.number from person_phones pp
          where pp.person_id = p.id
            and (v.adm or pp.show_in_directory or (v.mem and pp.share_with_household))
      ) u order by u.n)
  from v
  cross join people p
  left join house_heads hh on hh.house_no = p.house_no and hh.person_id = p.id and hh.confirmed
  where v.ok and p.house_no = p_house_no
  order by (hh.person_id is not null) desc,
           case when v.adm or v.mem then p.age end desc nulls last,
           p.full_name;
$$;


revoke execute on function household_cards(), household_detail(text) from public, anon;
grant execute on function household_cards(), household_detail(text) to authenticated;
