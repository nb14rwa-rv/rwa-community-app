-- Committee dashboard: admin-only aggregate read functions. No names, no amounts.
-- Each returns zero rows unless is_admin(). Charges count only when the person has an active
-- membership at that door (rwa_memberships.ended_on is null) and fee_type = 'subscription'.

create function dashboard_overview()
returns table (members_lm int, members_am int, doors_total int, doors_occupied int,
               doors_vacant int, doors_unknown int, doors_disputed int)
language sql stable security definer set search_path = public as $$
  select (select count(*) from rwa_memberships where ended_on is null and type = 'LM')::int,
         (select count(*) from rwa_memberships where ended_on is null and type = 'AM')::int,
         (select count(*) from houses)::int,
         (select count(*) from houses where status = 'occupied')::int,
         (select count(*) from houses where status = 'vacant')::int,
         (select count(*) from houses where status = 'unknown')::int,
         (select count(*) from houses where status = 'disputed')::int
  where is_admin();
$$;

create function dashboard_collections()
returns table (year int, charged int, paid int)
language sql stable security definer set search_path = public as $$
  select c.year, count(*)::int,
         (count(*) filter (where c.paid_amount >= c.amount))::int
  from (select fc.year, fc.amount,
               coalesce((select sum(pay.amount) from payments pay where pay.charge_id = fc.id), 0) as paid_amount
        from fee_charges fc
        where fc.fee_type = 'subscription'
          and exists (select 1 from rwa_memberships m
                      where m.person_id = fc.person_id and m.house_no = fc.house_no and m.ended_on is null)) c
  where is_admin()
  group by c.year
  order by c.year;
$$;

create function dashboard_overdue_doors(p_limit int default 100, p_from_year int default 2021, p_to_year int default 2024)
returns table (house_no text, owed_years int[], total_doors int)
language sql stable security definer set search_path = public as $$
  select d.house_no, d.owed_years, (count(*) over ())::int
  from (select fc.house_no, array_agg(distinct fc.year order by fc.year) as owed_years
        from fee_charges fc
        where fc.fee_type = 'subscription'
          and fc.year between p_from_year and p_to_year
          and exists (select 1 from rwa_memberships m
                      where m.person_id = fc.person_id and m.house_no = fc.house_no and m.ended_on is null)
          and coalesce((select sum(pay.amount) from payments pay where pay.charge_id = fc.id), 0) < fc.amount
        group by fc.house_no) d
  where is_admin()
  order by cardinality(d.owed_years) desc, d.house_no
  limit p_limit;
$$;

revoke execute on function dashboard_overview() from public, anon;
revoke execute on function dashboard_collections() from public, anon;
revoke execute on function dashboard_overdue_doors(int, int, int) from public, anon;
grant execute on function dashboard_overview() to authenticated;
grant execute on function dashboard_collections() to authenticated;
grant execute on function dashboard_overdue_doors(int, int, int) to authenticated;
