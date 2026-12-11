-- Home page data: household_cards() (one card per door) and household_detail(house_no) (one door's family).
-- Both are read-only, SECURITY DEFINER, callable by signed-in users only, and return zero rows unless the
-- caller is a verified resident or an admin. The privacy rules live here, not in the browser:
--   * A head of family appears only when the house_heads row is confirmed (proposals never leak), and is
--     withheld from non-admins when that person is hidden_from_directory.
--   * Residents see only confirmed, not-hidden people, and phones only where the person opted in
--     (people.show_phone, or person_phones.show_in_directory). Admins see everyone and every number.
--   * Age, gender and relatives, unconfirmed and hidden people appear only in household_detail, and only to
--     admins and members of that household. A household member also gets person_phones flagged
--     share_with_household.
--   * Voter IDs (person_identifiers) are never read or returned.

create or replace function household_cards()
returns table (house_no text, main_road text, cross_road text, head_name text, listed boolean,
               names text[], phones text[])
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
      ) u order by u.n)
  from houses h cross join v
  where is_verified_resident() or v.adm
  order by h.house_no;
$$;

create or replace function household_detail(p_house_no text)
returns table (person_id uuid, full_name text, is_head boolean, confirmed boolean, age int, gender text,
               relative_type text, relative_name text, phones text[])
language sql stable security definer set search_path = public as $$
  with v as (
    select is_admin() as adm,
           (p_house_no in (select my_house_nos())) as mem,
           (is_verified_resident() or is_admin()) as ok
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
    and (v.adm or v.mem or (p.confirmed and not p.hidden_from_directory))
  order by (hh.person_id is not null) desc,
           case when v.adm or v.mem then p.age end desc nulls last,
           p.full_name;
$$;

revoke execute on function household_cards(), household_detail(text) from public, anon;
grant execute on function household_cards(), household_detail(text) to authenticated;
