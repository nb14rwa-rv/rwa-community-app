-- Reminders page (admin only): the work list of overdue doors with reminder history and what was paid since, and the log.
-- See docs/superpowers/specs/2026-12-21-reminders-page-design.md. reminder_log is unchanged: it records that an admin
-- tapped Send (opened WhatsApp), not delivery.

-- Overdue means what dashboard_overdue_doors() means. paid_since_rupees is the net of payments (reversals are negative
-- rows) on the door's overdue charges dated on or after the last reminder's India date, never below 0; 0 when never reminded.
create or replace function reminder_worklist(p_from_year int default 2021, p_to_year int default 2024)
returns table (house_no text, main_road text, cross_road text, head_name text, owed_years int[], owed_rupees int,
               times int, last_sent_at timestamptz, paid_since_rupees int)
language sql stable security definer set search_path = public as $$
  with ov as (
    select fc.house_no,
           array_agg(distinct fc.year order by fc.year) as owed_years,
           sum(fc.amount - coalesce((select sum(pay.amount) from payments pay where pay.charge_id = fc.id), 0))::int as owed_rupees,
           array_agg(fc.id) as charge_ids
      from fee_charges fc
     where fc.fee_type = 'subscription' and fc.year between p_from_year and p_to_year
       and exists (select 1 from rwa_memberships m
                    where m.person_id = fc.person_id and m.house_no = fc.house_no and m.ended_on is null)
       and coalesce((select sum(pay.amount) from payments pay where pay.charge_id = fc.id), 0) < fc.amount
     group by fc.house_no
  ), last as (
    select r.house_no, max(r.sent_at) as last_sent_at, count(*)::int as times
      from reminder_log r where r.kind = 'door' group by r.house_no
  )
  select ov.house_no, h.main_road, h.cross_road,
         (select p.full_name from house_heads hh join people p on p.id = hh.person_id where hh.house_no = ov.house_no),
         ov.owed_years, ov.owed_rupees, coalesce(l.times, 0), l.last_sent_at,
         case when l.last_sent_at is null then 0
              else greatest(coalesce((select sum(pay.amount) from payments pay
                                       where pay.charge_id = any (ov.charge_ids)
                                         and pay.paid_on >= (l.last_sent_at at time zone 'Asia/Kolkata')::date), 0), 0)::int end
    from ov
    join houses h on h.house_no = ov.house_no
    left join last l on l.house_no = ov.house_no
   where is_admin()
   order by ov.owed_rupees desc, cardinality(ov.owed_years) desc, ov.house_no;
$$;

-- Newest first, at most 500. paid_since_rupees is for door reminders: net payments on any of the door's subscription
-- charges dated on or after the reminder's India date (0 for a group reminder).
create or replace function reminder_log_entries(p_limit int default 200)
returns table (id uuid, kind text, house_no text, head_name text, sent_at timestamptz, sent_by_name text, paid_since_rupees int)
language sql stable security definer set search_path = public as $$
  select r.id, r.kind, r.house_no,
         (select p.full_name from house_heads hh join people p on p.id = hh.person_id where hh.house_no = r.house_no),
         r.sent_at,
         (select p.full_name from people p where p.user_id = r.sent_by order by p.full_name limit 1),
         case when r.kind = 'group' then 0
              else greatest(coalesce((select sum(pay.amount) from payments pay join fee_charges fc on fc.id = pay.charge_id
                                       where fc.house_no = r.house_no and fc.fee_type = 'subscription'
                                         and pay.paid_on >= (r.sent_at at time zone 'Asia/Kolkata')::date), 0), 0)::int end
    from reminder_log r
   where is_admin()
   order by r.sent_at desc
   limit least(greatest(coalesce(p_limit, 200), 1), 500);
$$;

revoke execute on function reminder_worklist(int, int), reminder_log_entries(int) from public, anon;
grant execute on function reminder_worklist(int, int), reminder_log_entries(int) to authenticated;
