-- Admin Dashboard card: how many people by gender and age band. Counts only, never names. Admins only (everyone else
-- gets no rows). Counts every person on a door; a person with no date of birth or no gender is "unknown".
-- Bands match ageBand() in web/src/lib/directoryFilter.ts: under 18, 18-39, 40-59, 60 and over.
-- Rename this file to the version Supabase records when it is applied.
create function admin_demographics()
returns table (gender text, band text, n int)
language sql stable security definer set search_path = public as $$
  select case when p.gender in ('F', 'M', 'O') then p.gender else 'unknown' end,
         case
           when person_age(p.dob) is null then 'unknown'
           when person_age(p.dob) < 18 then 'u18'
           when person_age(p.dob) < 40 then '18-39'
           when person_age(p.dob) < 60 then '40-59'
           else '60+'
         end,
         count(*)::int
  from people p
  where is_admin() and p.house_no is not null
  group by 1, 2
  order by 1, 2;
$$;
revoke execute on function admin_demographics() from public, anon;
grant execute on function admin_demographics() to authenticated;
