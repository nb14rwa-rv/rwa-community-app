-- Overdue doors list gains the head of family's name and the total still unpaid over the same years.
-- Admin only (is_admin() in the where clause), as before. The head is the house_heads entry for the door,
-- confirmed or not (an admin is reading, and a best guess beats a blank). owed_rupees counts only the charges
-- that are still short, by what is short, for active members and the same year range as owed_years.
-- The return type changes, so the function is dropped and recreated (the grants go with it).

drop function dashboard_overdue_doors(int, int, int);

create function dashboard_overdue_doors(p_limit int default 100, p_from_year int default 2021, p_to_year int default 2024)
returns table (house_no text, owed_years int[], total_doors int, head_name text, owed_rupees int)
language sql stable security definer set search_path = public as $$
  select d.house_no, d.owed_years, (count(*) over ())::int,
         (select p.full_name from house_heads hh join people p on p.id = hh.person_id where hh.house_no = d.house_no),
         d.owed_rupees
  from (select fc.house_no,
               array_agg(distinct fc.year order by fc.year) as owed_years,
               sum(fc.amount - coalesce((select sum(pay.amount) from payments pay where pay.charge_id = fc.id), 0))::int as owed_rupees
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

revoke execute on function dashboard_overdue_doors(int, int, int) from public, anon;
grant execute on function dashboard_overdue_doors(int, int, int) to authenticated;
