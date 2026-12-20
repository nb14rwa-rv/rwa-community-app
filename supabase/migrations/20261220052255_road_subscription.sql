-- Subscription by road (admin charts). Spec: docs/superpowers/specs/2026-12-20-subscription-by-road-design.md
-- Admin-only. The paid rule is door_status()'s: a door is paid only when every counted subscription charge of the
-- year is fully paid. A door on both a main and a cross road appears under each. No names, no per-person amounts.

-- Internal: one row per charged door for the year, with what was collected (capped at the charge) and what is due.
-- Not callable by anyone signed in; the two functions below call it as the owner.
create or replace function road_door_rows(p_year int)
returns table (house_no text, main_road text, cross_road text, paid boolean, collected bigint, due bigint)
language sql stable security definer set search_path = public as $$
  with charges as (
    select h.house_no, h.main_road, h.cross_road, fc.amount,
           coalesce((select sum(pay.amount) from payments pay where pay.charge_id = fc.id), 0) as paid_amt
      from houses h
      join fee_charges fc on fc.house_no = h.house_no and fc.fee_type = 'subscription'
                         and fc.year = coalesce(p_year, current_fy())
     where exists (select 1 from rwa_memberships m
                    where m.person_id = fc.person_id and m.house_no = h.house_no and m.ended_on is null)
        or not exists (select 1 from rwa_memberships m
                        where m.person_id = fc.person_id and m.house_no = h.house_no)
  )
  select c.house_no, c.main_road, c.cross_road,
         bool_and(c.paid_amt >= c.amount),
         sum(least(c.paid_amt, c.amount))::bigint,
         sum(greatest(c.amount - c.paid_amt, 0))::bigint
    from charges c
   group by c.house_no, c.main_road, c.cross_road;
$$;
revoke execute on function road_door_rows(int) from public, anon, authenticated;

create or replace function road_subscription(p_year int default null)
returns table (road_kind text, road text, doors int, doors_paid int, doors_unpaid int, collected int, due int)
language sql stable security definer set search_path = public as $$
  with d as (select * from road_door_rows(p_year) where is_admin()),
  expanded as (
    select 'main'::text as kind, btrim(regexp_replace(d.main_road, '\s+', ' ', 'g')) as nm, d.paid, d.collected, d.due
      from d where nullif(btrim(d.main_road), '') is not null
    union all
    select 'cross', btrim(regexp_replace(d.cross_road, '\s+', ' ', 'g')), d.paid, d.collected, d.due
      from d where nullif(btrim(d.cross_road), '') is not null
    union all
    select 'none', 'No road on file', d.paid, d.collected, d.due
      from d where nullif(btrim(d.main_road), '') is null and nullif(btrim(d.cross_road), '') is null
  )
  select e.kind, min(e.nm), count(*)::int, (count(*) filter (where e.paid))::int, (count(*) filter (where not e.paid))::int,
         sum(e.collected)::int, sum(e.due)::int
    from expanded e
   group by e.kind, lower(e.nm)
   order by e.kind, 5 desc, 2;
$$;

create or replace function road_doors(p_kind text, p_road text, p_year int default null)
returns table (house_no text, paid boolean, due int)
language sql stable security definer set search_path = public as $$
  select d.house_no, d.paid, d.due::int
    from road_door_rows(p_year) d
   where is_admin()
     and case p_kind
           when 'main' then nullif(btrim(d.main_road), '') is not null
             and lower(btrim(regexp_replace(d.main_road, '\s+', ' ', 'g'))) = lower(btrim(regexp_replace(coalesce(p_road, ''), '\s+', ' ', 'g')))
           when 'cross' then nullif(btrim(d.cross_road), '') is not null
             and lower(btrim(regexp_replace(d.cross_road, '\s+', ' ', 'g'))) = lower(btrim(regexp_replace(coalesce(p_road, ''), '\s+', ' ', 'g')))
           when 'none' then nullif(btrim(d.main_road), '') is null and nullif(btrim(d.cross_road), '') is null
           else false
         end
   order by d.paid, d.house_no;
$$;

revoke execute on function road_subscription(int), road_doors(text, text, int) from public, anon;
grant execute on function road_subscription(int), road_doors(text, text, int) to authenticated;
