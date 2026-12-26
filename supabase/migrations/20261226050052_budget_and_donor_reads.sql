-- Admin-only read functions for event budgets and donor insights (counts, amounts and donor names; never granted to anon,
-- and every body is guarded by is_admin(), so a resident gets zero rows).
-- See docs/superpowers/specs/2026-12-21-event-budgets-and-donor-insights-design.md

-- ---------------------------------------------------------------- internal: live donations with a donor key
-- One row per original donation that has not been reversed. Donor identity is the person on the roll when set,
-- otherwise the trimmed, case-folded typed name (a "possible match"). in_scope: the event, or this financial year when null.
create or replace function donor_rows(p_event uuid)
returns table (k text, person_id uuid, donor_name text, house_no text, amount int, paid_on date,
               event_id uuid, method payment_method, in_scope boolean, possible boolean)
language sql stable security definer set search_path = public as $$
  select coalesce('p:' || d.person_id::text, 'n:' || lower(btrim(regexp_replace(d.donor_name, '\s+', ' ', 'g')))),
         d.person_id, d.donor_name, d.house_no, d.amount, d.paid_on, d.event_id, d.method,
         case when p_event is not null then d.event_id = p_event else current_fy(d.paid_on) = current_fy() end,
         d.person_id is null
    from donations d
   where d.reverses_donation_id is null and d.amount > 0
     and not exists (select 1 from donations r where r.reverses_donation_id = d.id);
$$;
revoke execute on function donor_rows(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- budget
create or replace function event_budget(p_event_id uuid)
returns table (line_id uuid, category text, label text, qty numeric, qty_variable_id uuid, unit_cost int, planned int, note text)
language sql stable security definer set search_path = public as $$
  select l.id, l.category, l.label, l.qty, l.qty_variable_id, l.unit_cost,
         round(case when l.qty_variable_id is null then l.qty else v.value end * l.unit_cost)::int, l.note
    from event_budget_lines l left join event_variables v on v.id = l.qty_variable_id
   where is_admin() and l.event_id = p_event_id
   order by l.created_at;
$$;

create or replace function event_variables_list(p_event_id uuid)
returns table (id uuid, name text, value numeric, used_by int)
language sql stable security definer set search_path = public as $$
  select v.id, v.name, v.value, (select count(*)::int from event_budget_lines l where l.qty_variable_id = v.id)
    from event_variables v
   where is_admin() and v.event_id = p_event_id
   order by v.created_at;
$$;

-- ---------------------------------------------------------------- overview: one row per event with funds activity or a budget, plus general funds
create or replace function event_fund_overview()
returns table (event_id uuid, title text, starts_on date, closed boolean, target int, budget int, collected int, spent int,
               balance int, donors int, avg_gift int, cash_share int, open_reimbursements int,
               open_reimbursement_amount int, cash_in_hand int, last_expense_on date)
language sql stable security definer set search_path = public as $$
  with ev as (
    select e.* from events e
     where exists (select 1 from donations d where d.event_id = e.id)
        or exists (select 1 from expenses x where x.event_id = e.id)
        or exists (select 1 from event_budget_lines b where b.event_id = e.id)
        or e.fund_target is not null
  ), base as (
    select e.id, e.title, e.starts_on, e.funds_closed_on is not null as closed, e.fund_target as target,
           fund_collected(e.id) as collected, fund_spent(e.id) as spent, e.funds_carried
      from ev e
    union all
    select null, 'General funds', null, false, null, fund_collected(null), fund_spent(null),
           coalesce((select sum(funds_carried) from events where funds_closed_on is not null), 0)::int
  )
  select b.id, b.title, b.starts_on, b.closed, b.target,
         (select coalesce(sum(round(case when l.qty_variable_id is null then l.qty else v.value end * l.unit_cost)), 0)::int
            from event_budget_lines l left join event_variables v on v.id = l.qty_variable_id
           where l.event_id is not distinct from b.id and b.id is not null),
         b.collected, b.spent,
         case when b.id is null then b.collected - b.spent + b.funds_carried
              when b.closed then 0 else b.collected - b.spent end,
         (select count(distinct r.k)::int from donor_rows(null) r where r.event_id is not distinct from b.id),
         coalesce(b.collected / nullif((select count(distinct r.k) from donor_rows(null) r where r.event_id is not distinct from b.id), 0), 0)::int,
         coalesce((select round(100.0 * sum(r.amount) filter (where r.method = 'cash') / nullif(sum(r.amount), 0))
                     from donor_rows(null) r where r.event_id is not distinct from b.id), 0)::int,
         (select n from fund_open_reimbursements(b.id)),
         (select total from fund_open_reimbursements(b.id)),
         case when b.id is null then fund_cash_raw(null) + coalesce((select sum(fund_cash_raw(e2.id)) from events e2 where e2.funds_closed_on is not null), 0)::int
              when b.closed then 0 else fund_cash_raw(b.id) end,
         (select max(x.spent_on) from expenses x where x.event_id is not distinct from b.id and x.reverses_expense_id is null)
    from base b
   where is_admin() and (b.id is not null or b.collected <> 0 or b.spent <> 0 or b.funds_carried <> 0)
   order by b.starts_on desc nulls last;
$$;

-- ---------------------------------------------------------------- donor insights
-- p_event_id null = the current financial year. One row per gift-size band; the summary columns repeat on each row.
create or replace function donor_insights(p_event_id uuid)
returns table (donors int, new_donors int, repeat_donors int, lapsed_donors int, from_roll int, outside int,
               owners int, tenants int, band_label text, band_count int)
language sql stable security definer set search_path = public as $$
  with per_key as (
    select r.k, bool_or(not r.possible) as on_roll, max(r.person_id::text)::uuid as person_id,
           coalesce(sum(r.amount) filter (where r.in_scope), 0) as scope_net,
           coalesce(sum(r.amount) filter (where not r.in_scope), 0) as prior_net
      from donor_rows(p_event_id) r group by r.k
  ), donors as (select * from per_key where scope_net > 0),
  sums as (
    select (select count(*) from donors)::int as donors,
           (select count(*) from donors where prior_net <= 0)::int as new_donors,
           (select count(*) from donors where prior_net > 0)::int as repeat_donors,
           (select count(*) from per_key where prior_net > 0 and scope_net <= 0)::int as lapsed_donors,
           (select count(*) from donors where on_roll)::int as from_roll,
           (select count(*) from donors where not on_roll)::int as outside,
           (select count(distinct d.k) from donors d join rwa_memberships m on m.person_id = d.person_id
             where m.type = 'LM' and m.ended_on is null)::int as owners,
           (select count(distinct d.k) from donors d join rwa_memberships m on m.person_id = d.person_id
             where m.type = 'AM' and m.ended_on is null)::int as tenants
  ), bands(label, lo, hi, ord) as (
    values ('Under 500', 0, 500, 1), ('500 to 999', 500, 1000, 2), ('1,000 to 4,999', 1000, 5000, 3), ('5,000 and over', 5000, 2147483647, 4)
  )
  select s.donors, s.new_donors, s.repeat_donors, s.lapsed_donors, s.from_roll, s.outside, s.owners, s.tenants,
         b.label, (select count(*)::int from donors d where d.scope_net >= b.lo and d.scope_net < b.hi)
    from sums s cross join bands b
   where is_admin()
   order by b.ord;
$$;

-- p_kind: 'top' (ten highest in scope) or 'lapsed' (gave before, nothing in scope; up to 50, newest gift first)
create or replace function donor_list(p_kind text, p_event_id uuid)
returns table (donor_key text, donor_name text, house_no text, possible_match boolean, total int, gifts int,
               events_given int, last_gift_on date)
language sql stable security definer set search_path = public as $$
  with per_key as (
    select r.k, (array_agg(r.donor_name order by r.paid_on desc))[1] as nm,
           (array_agg(r.house_no order by r.paid_on desc))[1] as hn,
           bool_and(r.possible) as possible,
           coalesce(sum(r.amount) filter (where r.in_scope), 0)::int as scope_net,
           coalesce(sum(r.amount) filter (where not r.in_scope), 0)::int as prior_net,
           count(*)::int as gifts,
           count(distinct coalesce(r.event_id::text, 'general'))::int as events_given,
           max(r.paid_on) as last_on
      from donor_rows(p_event_id) r group by r.k
  )
  select p.k, p.nm, p.hn, p.possible,
         case when p_kind = 'top' then p.scope_net else p.prior_net end,
         p.gifts, p.events_given, p.last_on
    from per_key p
   where is_admin()
     and ((p_kind = 'top' and p.scope_net > 0) or (p_kind = 'lapsed' and p.prior_net > 0 and p.scope_net <= 0))
   order by case when p_kind = 'top' then p.scope_net end desc nulls last, p.last_on desc
   limit case when p_kind = 'top' then 10 else 50 end;
$$;

-- Door numbers only. Non-vacant doors with no live donation linked to them.
create or replace function never_donated_doors()
returns table (house_no text)
language sql stable security definer set search_path = public as $$
  select h.house_no from houses h
   where is_admin() and h.status <> 'vacant'
     and not exists (select 1 from donor_rows(null) r where r.house_no = h.house_no)
   order by h.house_no;
$$;

revoke execute on function
  event_budget(uuid), event_variables_list(uuid), event_fund_overview(), donor_insights(uuid),
  donor_list(text, uuid), never_donated_doors()
  from public, anon;
grant execute on function
  event_budget(uuid), event_variables_list(uuid), event_fund_overview(), donor_insights(uuid),
  donor_list(text, uuid), never_donated_doors()
  to authenticated;
