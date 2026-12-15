-- Add people and doors from the app. Narrow SECURITY DEFINER functions, like save_listing: direct writes to
-- people and houses stay admin-only. See docs/superpowers/specs/2026-12-16-household-members-design.md.

-- ---------------------------------------------------------------- add_door
-- A tenant or a flat is its own door (91A/1, 91A/A, 13/1A), with its own family, fees and badge. An admin creates it
-- next to an existing door: same plot and roads, but its own household, so the owner's family never sees the tenant's.
create or replace function add_door(p_house_no text, p_like_house_no text default null)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_no text := upper(regexp_replace(btrim(coalesce(p_house_no, '')), '\s+', '', 'g'));
  v_like houses;
begin
  if not is_admin() then raise exception 'not allowed: admins only'; end if;
  if v_no !~ '^[A-Z0-9][A-Z0-9/-]{0,15}$' then
    raise exception 'door number must be letters, numbers, / or -, up to 16 characters';
  end if;
  if exists (select 1 from houses where upper(house_no) = v_no) then raise exception 'this door already exists'; end if;
  if p_like_house_no is not null then
    select * into v_like from houses where house_no = p_like_house_no;
    if not found then raise exception 'unknown door to copy from'; end if;
  end if;

  insert into houses (house_no, plot_no, status, main_road, cross_road)
  values (v_no, v_like.plot_no, 'occupied', v_like.main_road, v_like.cross_road);

  perform log_action('door_added', 'houses', v_no, jsonb_build_object('like', p_like_house_no));
  return v_no;
end $$;

-- ---------------------------------------------------------------- add_household_member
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
begin
  if not (v_admin or p_house_no in (select my_house_nos())) then
    raise exception 'not allowed: you can only add people to your own door';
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
  if exists (select 1 from people where house_no = p_house_no and lower(full_name) = lower(v_name)) then
    raise exception 'this door already has a person with that name';
  end if;

  insert into people (house_no, full_name, age, gender, relative_type, relative_name, source, confirmed)
  values (p_house_no, v_name, p_age, p_gender, nullif(btrim(p_relative_type), ''), nullif(btrim(p_relative_name), ''), 'self', false)
  returning id into v_id;

  if v_phone <> '' then
    insert into person_phones (person_id, number, share_with_household) values (v_id, v_phone, true);
  end if;
  if p_rwa_role is not null then perform admin_add_new_member(v_id, p_rwa_role); end if;

  perform log_action('household_member_added', 'people', v_id::text,
                     jsonb_build_object('house_no', p_house_no, 'by_admin', v_admin, 'rwa_role', p_rwa_role));
  return v_id;
end $$;

revoke execute on function add_door(text, text) from public, anon;
revoke execute on function add_household_member(text, text, int, text, text, text, text, text) from public, anon;
grant execute on function add_door(text, text) to authenticated;
grant execute on function add_household_member(text, text, int, text, text, text, text, text) to authenticated;

-- ---------------------------------------------------------------- edit_household_member
-- Name, age, gender and relationship of someone on the caller's own door (or any door for an admin). A person who has
-- signed in is edited by themselves or an admin only. Before and after values are audited.
create or replace function edit_household_member(
  p_person_id uuid, p_full_name text, p_age int default null, p_gender text default null,
  p_relative_type text default null, p_relative_name text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_admin boolean := is_admin();
  v_p people;
  v_name text := regexp_replace(btrim(coalesce(p_full_name, '')), '\s+', ' ', 'g');
begin
  select * into v_p from people where id = p_person_id for update;
  if not found or v_p.house_no is null then raise exception 'person not found'; end if;
  if not (v_admin or v_p.house_no in (select my_house_nos())) then
    raise exception 'not allowed: you can only edit people on your own door';
  end if;
  if not v_admin and v_p.user_id is not null and v_p.id is distinct from my_person_id() then
    raise exception 'not allowed: this person has signed in, so only they or the committee can edit them';
  end if;
  if v_name = '' then raise exception 'name is required'; end if;
  if length(v_name) > 100 then raise exception 'name is too long'; end if;
  if p_age is not null and (p_age < 0 or p_age > 130) then raise exception 'age must be between 0 and 130'; end if;
  if p_gender is not null and p_gender not in ('M', 'F', 'O') then raise exception 'gender must be M, F or O'; end if;
  if p_relative_type is not null and length(p_relative_type) > 30 then raise exception 'relationship is too long'; end if;
  if p_relative_name is not null and length(p_relative_name) > 100 then raise exception 'relative name is too long'; end if;
  if exists (select 1 from people where house_no = v_p.house_no and lower(full_name) = lower(v_name) and id <> v_p.id) then
    raise exception 'this door already has a person with that name';
  end if;

  update people set full_name = v_name, age = p_age, gender = p_gender,
         relative_type = nullif(btrim(p_relative_type), ''), relative_name = nullif(btrim(p_relative_name), '')
   where id = v_p.id;

  perform log_action('household_member_edited', 'people', v_p.id::text, jsonb_build_object(
    'house_no', v_p.house_no, 'by_admin', v_admin,
    'before', jsonb_build_object('name', v_p.full_name, 'age', v_p.age, 'gender', v_p.gender,
                                 'relative_type', v_p.relative_type, 'relative_name', v_p.relative_name),
    'after', jsonb_build_object('name', v_name, 'age', p_age, 'gender', p_gender,
                                'relative_type', nullif(btrim(p_relative_type), ''), 'relative_name', nullif(btrim(p_relative_name), ''))));
end $$;

-- ---------------------------------------------------------------- remove_household_member
-- Takes a person off the door (house_no set to null); nothing is deleted, so their roll data and any fee history stay.
-- A resident may remove only someone with no login, no RWA membership, no fee records who is not the head; anything
-- else goes to the committee. An admin may remove anyone without a login: an active membership is ended today, and a
-- head-of-family record for the person is cleared.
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
  if not (v_admin or v_p.house_no in (select my_house_nos())) then
    raise exception 'not allowed: you can only remove people from your own door';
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

revoke execute on function edit_household_member(uuid, text, int, text, text, text) from public, anon;
revoke execute on function remove_household_member(uuid) from public, anon;
grant execute on function edit_household_member(uuid, text, int, text, text, text) to authenticated;
grant execute on function remove_household_member(uuid) to authenticated;
