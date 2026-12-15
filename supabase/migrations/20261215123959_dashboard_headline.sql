-- Dashboard headline row and rupee columns. Admin-only aggregates: no names, no per-door amounts.
-- Charges count only for an active member (rwa_memberships.ended_on is null), fee_type = 'subscription'.
-- Paid is the sum of payments on the charge; reversals are negative rows, so they net out.

create function dashboard_headline()
returns table (fy_year int, fy_billed int, fy_collected int, outstanding_rupees int, outstanding_doors int,
               last_payment_on date, days_stale int, doors_nonvacant int, doors_with_member int,
               people_total int, people_signed_in int, signups_7d int, doors_with_head int,
               pending_listings int, pending_claims int, stale_invites int, needs_you int)
language sql stable security definer set search_path = public as $$
  with ch as (
    select fc.house_no, fc.year, fc.amount,
           coalesce((select sum(pay.amount) from payments pay where pay.charge_id = fc.id), 0) as paid
    from fee_charges fc
    where fc.fee_type = 'subscription'
      and exists (select 1 from rwa_memberships m
                  where m.person_id = fc.person_id and m.house_no = fc.house_no and m.ended_on is null)
  ), x as (
    select current_fy() as fy_year,
           (select coalesce(sum(amount), 0) from ch where year = current_fy())::int as fy_billed,
           (select coalesce(sum(paid), 0) from ch where year = current_fy())::int as fy_collected,
           (select coalesce(sum(amount - paid), 0) from ch
             where year between 2021 and current_fy() - 1 and amount - paid > 0)::int as outstanding_rupees,
           (select count(distinct house_no) from ch
             where year between 2021 and current_fy() - 1 and amount - paid > 0)::int as outstanding_doors,
           (select max(paid_on) from payments) as last_payment_on,
           (select count(*) from houses where status <> 'vacant')::int as doors_nonvacant,
           (select count(*) from houses h where h.status <> 'vacant'
              and exists (select 1 from rwa_memberships m where m.house_no = h.house_no and m.ended_on is null))::int as doors_with_member,
           (select count(*) from people)::int as people_total,
           (select count(*) from people where user_id is not null)::int as people_signed_in,
           (select count(*) from auth.users where created_at >= now() - interval '7 days')::int as signups_7d,
           (select count(*) from houses h where h.status <> 'vacant'
              and exists (select 1 from house_heads hh where hh.house_no = h.house_no and hh.confirmed))::int as doors_with_head,
           (select count(*) from business_listings where status = 'pending')::int as pending_listings,
           (select count(*) from house_claims where status = 'pending')::int as pending_claims,
           (select count(*) from person_invites
             where redeemed_at is null and revoked_at is null and expires_at < now())::int as stale_invites
  )
  select x.fy_year, x.fy_billed, x.fy_collected, x.outstanding_rupees, x.outstanding_doors,
         x.last_payment_on, (current_date - x.last_payment_on)::int, x.doors_nonvacant, x.doors_with_member,
         x.people_total, x.people_signed_in, x.signups_7d, x.doors_with_head,
         x.pending_listings, x.pending_claims, x.stale_invites,
         x.pending_listings + x.pending_claims + x.stale_invites
  from x
  where is_admin();
$$;

-- The return type gains two columns, so the function is dropped and recreated (the grants go with it).
drop function dashboard_collections();

create function dashboard_collections()
returns table (year int, charged int, paid int, billed_rupees int, collected_rupees int)
language sql stable security definer set search_path = public as $$
  select c.year, count(*)::int,
         (count(*) filter (where c.paid_amount >= c.amount))::int,
         sum(c.amount)::int,
         sum(c.paid_amount)::int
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

revoke execute on function dashboard_headline() from public, anon;
revoke execute on function dashboard_collections() from public, anon;
grant execute on function dashboard_headline() to authenticated;
grant execute on function dashboard_collections() to authenticated;
