-- Residents ask for family members to be added or removed; an admin approves or rejects. Spec:
-- docs/superpowers/specs/2026-12-17-household-change-requests-design.md.
-- add_household_member and remove_household_member become admin-only (a resident used to call them directly), so the
-- request is the only route for a resident. Editing a member's details stays direct.

create table household_change_requests (
  id uuid primary key default gen_random_uuid(),
  house_no text not null references houses(house_no),
  kind text not null check (kind in ('add', 'remove')),
  person_id uuid references people(id),            -- remove only
  full_name text not null,                         -- the person to add, or the name of the person to remove (kept after removal)
  age int, gender text, relative_type text, relative_name text, phone text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  requested_by uuid not null,
  requested_at timestamptz not null default now(),
  decided_by uuid, decided_at timestamptz, decision_note text,
  check ((kind = 'add' and person_id is null) or (kind = 'remove' and person_id is not null))
);
create index household_change_requests_house on household_change_requests (house_no, status);
alter table household_change_requests enable row level security;
create policy hcr_read on household_change_requests for select to authenticated
  using (is_admin() or house_no in (select my_house_nos()));
grant select on household_change_requests to authenticated;

-- ---------------------------------------------------------------- request (resident of the door)
create or replace function request_household_change(
  p_house_no text, p_kind text, p_person_id uuid default null, p_full_name text default null,
  p_age int default null, p_gender text default null, p_relative_type text default null,
  p_relative_name text default null, p_phone text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_name text := regexp_replace(btrim(coalesce(p_full_name, '')), '\s+', ' ', 'g');
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_p people;
  v_id uuid;
begin
  if auth.uid() is null or p_house_no not in (select my_house_nos()) then
    raise exception 'not allowed: you can only send requests for your own door';
  end if;
  if p_kind not in ('add', 'remove') then raise exception 'kind must be add or remove'; end if;
  if (select count(*) from household_change_requests where house_no = p_house_no and status = 'pending') >= 10 then
    raise exception 'this door already has 10 requests waiting for the committee';
  end if;

  if p_kind = 'add' then
    if v_name = '' then raise exception 'name is required'; end if;
    if length(v_name) > 100 then raise exception 'name is too long'; end if;
    if p_age is not null and (p_age < 0 or p_age > 130) then raise exception 'age must be between 0 and 130'; end if;
    if p_gender is not null and p_gender not in ('M', 'F', 'O') then raise exception 'gender must be M, F or O'; end if;
    if p_relative_type is not null and length(p_relative_type) > 30 then raise exception 'relationship is too long'; end if;
    if p_relative_name is not null and length(p_relative_name) > 100 then raise exception 'relative name is too long'; end if;
    if v_phone <> '' and length(v_phone) not between 10 and 13 then raise exception 'phone number looks wrong'; end if;
    if (select count(*) from people where house_no = p_house_no) >= 20 then
      raise exception 'this door already has the most people a household can add: ask the committee';
    end if;
    if exists (select 1 from people where house_no = p_house_no and lower(full_name) = lower(v_name)) then
      raise exception 'this door already has a person with that name';
    end if;
    if exists (select 1 from household_change_requests where house_no = p_house_no and kind = 'add'
                and status = 'pending' and lower(full_name) = lower(v_name)) then
      raise exception 'a request to add this person is already waiting for the committee';
    end if;
    insert into household_change_requests (house_no, kind, full_name, age, gender, relative_type, relative_name, phone, requested_by)
    values (p_house_no, 'add', v_name, p_age, p_gender, nullif(btrim(p_relative_type), ''), nullif(btrim(p_relative_name), ''),
            nullif(v_phone, ''), auth.uid())
    returning id into v_id;
  else
    select * into v_p from people where id = p_person_id;
    if not found or v_p.house_no is distinct from p_house_no then raise exception 'person not found on this door'; end if;
    if v_p.user_id is not null then raise exception 'this person has signed in: ask the committee to unlink them first'; end if;
    if exists (select 1 from household_change_requests where person_id = v_p.id and kind = 'remove' and status = 'pending') then
      raise exception 'a request to remove this person is already waiting for the committee';
    end if;
    insert into household_change_requests (house_no, kind, person_id, full_name, requested_by)
    values (p_house_no, 'remove', v_p.id, v_p.full_name, auth.uid())
    returning id into v_id;
  end if;

  perform log_action('household_change_requested', 'household_change_requests', v_id::text,
                     jsonb_build_object('house_no', p_house_no, 'kind', p_kind));
  return v_id;
end $$;

-- ---------------------------------------------------------------- cancel (the door's own residents)
create or replace function cancel_household_change(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_r household_change_requests;
begin
  select * into v_r from household_change_requests where id = p_id for update;
  if not found or not (is_admin() or v_r.house_no in (select my_house_nos())) then raise exception 'request not found'; end if;
  if v_r.status <> 'pending' then raise exception 'this request has already been decided'; end if;
  update household_change_requests set status = 'cancelled', decided_by = auth.uid(), decided_at = now() where id = p_id;
  perform log_action('household_change_cancelled', 'household_change_requests', p_id::text, jsonb_build_object('house_no', v_r.house_no));
end $$;

-- ---------------------------------------------------------------- decide (admin)
-- Approving an add creates the person (unconfirmed, source self); approving a remove takes them off the door and, as
-- for any admin removal, ends an open RWA membership and a head-of-family record. If that fails the request stays pending.
create or replace function decide_household_change(p_id uuid, p_approve boolean, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_r household_change_requests;
begin
  if not is_admin() then raise exception 'not allowed: admins only'; end if;
  select * into v_r from household_change_requests where id = p_id for update;
  if not found then raise exception 'request not found'; end if;
  if v_r.status <> 'pending' then raise exception 'this request has already been decided'; end if;
  if p_approve then
    if v_r.kind = 'add' then
      perform add_household_member(v_r.house_no, v_r.full_name, v_r.age, v_r.gender, v_r.relative_type, v_r.relative_name, v_r.phone, null);
    else
      perform remove_household_member(v_r.person_id);
    end if;
  end if;
  update household_change_requests
     set status = case when p_approve then 'approved' else 'rejected' end,
         decided_by = auth.uid(), decided_at = now(), decision_note = nullif(left(btrim(coalesce(p_note, '')), 300), '')
   where id = p_id;
  perform log_action(case when p_approve then 'household_change_approved' else 'household_change_rejected' end,
                     'household_change_requests', p_id::text,
                     jsonb_build_object('house_no', v_r.house_no, 'kind', v_r.kind, 'requested_by', v_r.requested_by));
end $$;

-- ---------------------------------------------------------------- pending list for the Admin page
create or replace function pending_household_changes()
returns table (id uuid, house_no text, kind text, full_name text, age int, gender text, relative_type text,
               relative_name text, phone text, requested_at timestamptz, is_head boolean, is_member boolean)
language sql stable security definer set search_path = public as $$
  select r.id, r.house_no, r.kind, r.full_name, r.age, r.gender, r.relative_type, r.relative_name, r.phone, r.requested_at,
         r.kind = 'remove' and exists (select 1 from house_heads h where h.person_id = r.person_id),
         r.kind = 'remove' and exists (select 1 from rwa_memberships m where m.person_id = r.person_id and m.ended_on is null)
  from household_change_requests r
  where r.status = 'pending' and is_admin()
  order by r.requested_at;
$$;

-- ---------------------------------------------------------------- admin-only add and remove
create or replace function add_household_member(
  p_house_no text, p_full_name text, p_age int default null, p_gender text default null,
  p_relative_type text default null, p_relative_name text default null, p_phone text default null,
  p_rwa_role text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_admin boolean := is_admin();
  v_name text := regexp_replace(btrim(coalesce(p_full_name, '')), '\s+', ' ', 'g');
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_id uuid;
  v_first boolean;
  v_head_set boolean := false;
begin
  if not v_admin then
    raise exception 'not allowed: ask the committee, or send a request from your household page';
  end if;
  if not exists (select 1 from houses where house_no = p_house_no) then raise exception 'unknown door'; end if;
  if v_name = '' then raise exception 'name is required'; end if;
  if length(v_name) > 100 then raise exception 'name is too long'; end if;
  if p_age is not null and (p_age < 0 or p_age > 130) then raise exception 'age must be between 0 and 130'; end if;
  if p_gender is not null and p_gender not in ('M', 'F', 'O') then raise exception 'gender must be M, F or O'; end if;
  if p_relative_type is not null and length(p_relative_type) > 30 then raise exception 'relationship is too long'; end if;
  if p_relative_name is not null and length(p_relative_name) > 100 then raise exception 'relative name is too long'; end if;
  if v_phone <> '' and length(v_phone) not between 10 and 13 then raise exception 'phone number looks wrong'; end if;
  if p_rwa_role is not null and not v_admin then raise exception 'not allowed: only admins register RWA members'; end if;
  if p_rwa_role is not null and p_rwa_role not in ('owner', 'tenant') then raise exception 'role must be owner or tenant'; end if;
  if not v_admin and (select count(*) from people where house_no = p_house_no) >= 20 then
    raise exception 'this door already has the most people a household can add: ask the committee';
  end if;
  if exists (select 1 from people where house_no = p_house_no and lower(full_name) = lower(v_name)) then
    raise exception 'this door already has a person with that name';
  end if;

  v_first := not exists (select 1 from people where house_no = p_house_no);

  insert into people (house_no, full_name, age, gender, relative_type, relative_name, source, confirmed)
  values (p_house_no, v_name, p_age, p_gender, nullif(btrim(p_relative_type), ''), nullif(btrim(p_relative_name), ''), 'self', false)
  returning id into v_id;

  if v_phone <> '' then
    insert into person_phones (person_id, number, share_with_household) values (v_id, v_phone, true);
  end if;
  if p_rwa_role is not null then perform admin_add_new_member(v_id, p_rwa_role); end if;

  -- The first person an admin puts on an empty door is its head of family, so the Households list shows a name.
  -- A resident's add never sets a head: a head's name is shown publicly, so only the committee confirms one.
  if v_admin and v_first and not exists (select 1 from house_heads where house_no = p_house_no and confirmed) then
    insert into house_heads (house_no, person_id, source, confirmed) values (p_house_no, v_id, 'committee', true)
    on conflict (house_no) do update set person_id = excluded.person_id, source = 'committee', confirmed = true;
    v_head_set := true;
  end if;

  perform log_action('household_member_added', 'people', v_id::text,
                     jsonb_build_object('house_no', p_house_no, 'by_admin', v_admin, 'rwa_role', p_rwa_role, 'made_head', v_head_set));
  return v_id;
end $$;

create or replace function remove_household_member(p_person_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_admin boolean := is_admin();
  v_p people;
  v_head boolean;
  v_member boolean;
  v_fees boolean;
begin
  select * into v_p from people where id = p_person_id for update;
  if not found or v_p.house_no is null then raise exception 'person not found'; end if;
  if not v_admin then
    raise exception 'not allowed: ask the committee, or send a request from your household page';
  end if;
  if v_p.user_id is not null then
    raise exception 'this person has signed in: the committee must unlink them first';
  end if;
  v_head := exists (select 1 from house_heads where house_no = v_p.house_no and person_id = v_p.id);
  v_member := exists (select 1 from rwa_memberships where person_id = v_p.id and ended_on is null);
  v_fees := exists (select 1 from fee_charges where person_id = v_p.id);
  if not v_admin and (v_head or v_member or v_fees) then
    raise exception 'ask the committee to remove this person: they are the head of family, an RWA member or have fee records';
  end if;

  if v_admin then
    update rwa_memberships set ended_on = current_date where person_id = v_p.id and ended_on is null;
    delete from house_heads where person_id = v_p.id;
  end if;
  update people set house_no = null where id = v_p.id;

  perform log_action('household_member_removed', 'people', v_p.id::text, jsonb_build_object(
    'house_no', v_p.house_no, 'name', v_p.full_name, 'by_admin', v_admin,
    'was_head', v_head, 'had_membership', v_member));
end $$;

revoke execute on function add_household_member(text, text, int, text, text, text, text, text) from public, anon;
revoke execute on function remove_household_member(uuid) from public, anon;
grant execute on function add_household_member(text, text, int, text, text, text, text, text) to authenticated;
grant execute on function remove_household_member(uuid) to authenticated;
revoke execute on function request_household_change(text, text, uuid, text, int, text, text, text, text) from public, anon;
revoke execute on function cancel_household_change(uuid) from public, anon;
revoke execute on function decide_household_change(uuid, boolean, text) from public, anon;
revoke execute on function pending_household_changes() from public, anon;
grant execute on function request_household_change(text, text, uuid, text, int, text, text, text, text) to authenticated;
grant execute on function cancel_household_change(uuid) to authenticated;
grant execute on function decide_household_change(uuid, boolean, text) to authenticated;
grant execute on function pending_household_changes() to authenticated;
