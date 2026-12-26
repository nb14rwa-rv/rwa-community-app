-- Event budgets (admin-only): a fundraising target, named variables and budget lines per event.
-- See docs/superpowers/specs/2026-12-21-event-budgets-and-donor-insights-design.md
-- Plans, not money records: editable through the functions below, audit-logged, frozen once the event's funds are closed.

alter table events add column fund_target int check (fund_target is null or fund_target >= 0);

create table event_variables (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  value numeric not null check (value >= 0),
  created_at timestamptz not null default now()
);
create unique index event_variables_name on event_variables (event_id, lower(btrim(name)));

create table event_budget_lines (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events on delete cascade,
  category text not null check (category in
    ('stage', 'food', 'sound_light', 'printing', 'decor', 'performers', 'transport', 'supplies', 'other')),
  label text not null check (char_length(btrim(label)) between 1 and 80),
  qty numeric not null default 1 check (qty >= 0),
  qty_variable_id uuid references event_variables,
  unit_cost int not null check (unit_cost >= 0),
  note text check (char_length(note) <= 300),
  created_at timestamptz not null default now()
);
create index event_budget_lines_event on event_budget_lines (event_id);

alter table event_variables enable row level security;
alter table event_budget_lines enable row level security;
create policy event_variables_read on event_variables for select to authenticated using (is_admin());
create policy event_budget_lines_read on event_budget_lines for select to authenticated using (is_admin());
grant select on event_variables, event_budget_lines to authenticated;

-- ---------------------------------------------------------------- helper: the event must exist and be open
create or replace function budget_open_event(p_event_id uuid) returns void
language plpgsql stable security definer set search_path = public as $$
declare v_event events;
begin
  select * into v_event from events where id = p_event_id;
  if not found then raise exception 'event not found'; end if;
  if v_event.funds_closed_on is not null then raise exception 'the funds of this event are closed'; end if;
end $$;
revoke execute on function budget_open_event(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- variables
create or replace function save_event_variable(p_event_id uuid, p_id uuid, p_name text, p_value numeric)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_name text := nullif(btrim(p_name), '');
  v_id uuid := p_id;
  v_event uuid := p_event_id;
begin
  if not is_admin() then raise exception 'not allowed: admins only'; end if;
  if p_id is not null then
    select event_id into v_event from event_variables where id = p_id;
    if not found then raise exception 'variable not found'; end if;
  end if;
  perform budget_open_event(v_event);
  if v_name is null or char_length(v_name) > 40 then raise exception 'name the variable (40 characters at most)'; end if;
  if p_value is null or p_value < 0 then raise exception 'the value cannot be negative'; end if;
  if exists (select 1 from event_variables where event_id = v_event and lower(btrim(name)) = lower(v_name)
                and id is distinct from p_id) then
    raise exception 'this event already has a variable with that name';
  end if;
  if p_id is null then
    insert into event_variables (event_id, name, value) values (v_event, v_name, p_value) returning id into v_id;
  else
    update event_variables set name = v_name, value = p_value where id = p_id;
  end if;
  perform log_action('budget_variable_saved', 'event_variables', v_id::text,
                     jsonb_build_object('event_id', v_event, 'name', v_name, 'value', p_value));
  return v_id;
end $$;

create or replace function delete_event_variable(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_row event_variables;
begin
  if not is_admin() then raise exception 'not allowed: admins only'; end if;
  select * into v_row from event_variables where id = p_id;
  if not found then raise exception 'variable not found'; end if;
  perform budget_open_event(v_row.event_id);
  if exists (select 1 from event_budget_lines where qty_variable_id = p_id) then
    raise exception 'a budget line still uses this variable';
  end if;
  delete from event_variables where id = p_id;
  perform log_action('budget_variable_deleted', 'event_variables', p_id::text,
                     jsonb_build_object('event_id', v_row.event_id, 'name', v_row.name));
end $$;

-- ---------------------------------------------------------------- lines
create or replace function save_budget_line(
  p_event_id uuid, p_id uuid, p_category text, p_label text, p_qty numeric,
  p_qty_variable_id uuid, p_unit_cost int, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_label text := nullif(btrim(p_label), '');
  v_note text := nullif(btrim(p_note), '');
  v_id uuid := p_id;
  v_event uuid := p_event_id;
begin
  if not is_admin() then raise exception 'not allowed: admins only'; end if;
  if p_id is not null then
    select event_id into v_event from event_budget_lines where id = p_id;
    if not found then raise exception 'budget line not found'; end if;
  end if;
  perform budget_open_event(v_event);
  if p_category is null or p_category not in
     ('stage', 'food', 'sound_light', 'printing', 'decor', 'performers', 'transport', 'supplies', 'other') then
    raise exception 'choose a category';
  end if;
  if v_label is null or char_length(v_label) > 80 then raise exception 'name the line (80 characters at most)'; end if;
  if p_unit_cost is null or p_unit_cost < 0 then raise exception 'the unit cost cannot be negative'; end if;
  if p_qty_variable_id is null and (p_qty is null or p_qty < 0) then raise exception 'the quantity cannot be negative'; end if;
  if p_qty_variable_id is not null and not exists
     (select 1 from event_variables where id = p_qty_variable_id and event_id = v_event) then
    raise exception 'that variable belongs to another event';
  end if;
  if char_length(v_note) > 300 then raise exception 'note is too long (300 characters at most)'; end if;
  if p_id is null then
    insert into event_budget_lines (event_id, category, label, qty, qty_variable_id, unit_cost, note)
    values (v_event, p_category, v_label, coalesce(p_qty, 1), p_qty_variable_id, p_unit_cost, v_note) returning id into v_id;
  else
    update event_budget_lines
       set category = p_category, label = v_label, qty = coalesce(p_qty, 1), qty_variable_id = p_qty_variable_id,
           unit_cost = p_unit_cost, note = v_note
     where id = p_id;
  end if;
  perform log_action('budget_line_saved', 'event_budget_lines', v_id::text,
                     jsonb_build_object('event_id', v_event, 'category', p_category, 'label', v_label,
                                        'qty', p_qty, 'qty_variable_id', p_qty_variable_id, 'unit_cost', p_unit_cost));
  return v_id;
end $$;

create or replace function delete_budget_line(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_row event_budget_lines;
begin
  if not is_admin() then raise exception 'not allowed: admins only'; end if;
  select * into v_row from event_budget_lines where id = p_id;
  if not found then raise exception 'budget line not found'; end if;
  perform budget_open_event(v_row.event_id);
  delete from event_budget_lines where id = p_id;
  perform log_action('budget_line_deleted', 'event_budget_lines', p_id::text,
                     jsonb_build_object('event_id', v_row.event_id, 'category', v_row.category, 'label', v_row.label));
end $$;

-- ---------------------------------------------------------------- target
create or replace function set_fund_target(p_event_id uuid, p_target int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not allowed: admins only'; end if;
  perform budget_open_event(p_event_id);
  if p_target is not null and p_target < 0 then raise exception 'the target cannot be negative'; end if;
  update events set fund_target = p_target where id = p_event_id;
  perform log_action('fund_target_set', 'events', p_event_id::text, jsonb_build_object('target', p_target));
end $$;

-- ---------------------------------------------------------------- copy from another event
create or replace function copy_event_budget(p_from uuid, p_to uuid, p_replace boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare
  v record;
  v_map jsonb := '{}'::jsonb;
  v_new uuid;
begin
  if not is_admin() then raise exception 'not allowed: admins only'; end if;
  if p_from is not distinct from p_to then raise exception 'choose a different event to copy from'; end if;
  if not exists (select 1 from events where id = p_from) then raise exception 'event not found'; end if;
  perform budget_open_event(p_to);
  if exists (select 1 from event_budget_lines where event_id = p_to) or exists (select 1 from event_variables where event_id = p_to) then
    if not coalesce(p_replace, false) then raise exception 'this event already has a budget'; end if;
    delete from event_budget_lines where event_id = p_to;
    delete from event_variables where event_id = p_to;
  end if;
  for v in select * from event_variables where event_id = p_from loop
    insert into event_variables (event_id, name, value) values (p_to, v.name, v.value) returning id into v_new;
    v_map := v_map || jsonb_build_object(v.id::text, v_new::text);
  end loop;
  insert into event_budget_lines (event_id, category, label, qty, qty_variable_id, unit_cost, note)
  select p_to, l.category, l.label, l.qty, (v_map ->> l.qty_variable_id::text)::uuid, l.unit_cost, l.note
    from event_budget_lines l where l.event_id = p_from;
  update events set fund_target = (select fund_target from events where id = p_from)
   where id = p_to and fund_target is null;
  perform log_action('budget_copied', 'events', p_to::text, jsonb_build_object('from_event', p_from, 'replaced', coalesce(p_replace, false)));
end $$;

revoke execute on function
  save_event_variable(uuid, uuid, text, numeric), delete_event_variable(uuid),
  save_budget_line(uuid, uuid, text, text, numeric, uuid, int, text), delete_budget_line(uuid),
  set_fund_target(uuid, int), copy_event_budget(uuid, uuid, boolean)
  from public, anon;
grant execute on function
  save_event_variable(uuid, uuid, text, numeric), delete_event_variable(uuid),
  save_budget_line(uuid, uuid, text, text, numeric, uuid, int, text), delete_budget_line(uuid),
  set_fund_target(uuid, int), copy_event_budget(uuid, uuid, boolean)
  to authenticated;
