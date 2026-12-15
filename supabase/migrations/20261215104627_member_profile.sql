-- Occupation and blood group for each person (both optional), plus two separate opt-ins:
--   share_occupation   : show the occupation in the resident Directory
--   share_blood_donor  : list the person as an emergency blood donor in the resident Directory, with a phone number
-- Raw values are visible to the person, their household and admins; the Directory shows a value only for an opted-in
-- person, to signed-in verified residents and admins, never publicly.
alter table people
  add column occupation text check (occupation is null or length(occupation) <= 60),
  add column blood_group text check (blood_group in ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-')),
  add column share_occupation boolean not null default false,
  add column share_blood_donor boolean not null default false,
  add constraint people_occupation_shared check (not share_occupation or occupation is not null),
  add constraint people_donor_has_group check (not share_blood_donor or blood_group is not null);

-- ---------------------------------------------------------------- member_profiles
-- The two fields and the two switches for everyone on a door, for that household and admins only.
create or replace function member_profiles(p_house_no text)
returns table (person_id uuid, occupation text, blood_group text, share_occupation boolean, share_blood_donor boolean)
language sql stable security definer set search_path = public as $$
  select p.id, p.occupation, p.blood_group, p.share_occupation, p.share_blood_donor
  from people p
  where p.house_no = p_house_no and (is_admin() or p_house_no in (select my_house_nos()));
$$;

-- ---------------------------------------------------------------- set_member_profile
-- A person who has signed in sets their own; for someone without a login an adult in the household or an admin records it
-- on their behalf. The donor switch needs a blood group, an age of 18 or more, and a phone number on file.
create or replace function set_member_profile(
  p_person_id uuid, p_occupation text, p_blood_group text,
  p_share_occupation boolean default false, p_share_blood_donor boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_admin boolean := is_admin();
  v_p people;
  v_occ text := nullif(regexp_replace(btrim(coalesce(p_occupation, '')), '\s+', ' ', 'g'), '');
  v_bg text := nullif(upper(btrim(coalesce(p_blood_group, ''))), '');
  v_so boolean := coalesce(p_share_occupation, false);
  v_sb boolean := coalesce(p_share_blood_donor, false);
begin
  select * into v_p from people where id = p_person_id for update;
  if not found or v_p.house_no is null then raise exception 'person not found'; end if;
  if not (v_admin or v_p.house_no in (select my_house_nos())) then
    raise exception 'not allowed: you can only edit people on your own door';
  end if;
  if not v_admin and v_p.user_id is not null and v_p.id is distinct from my_person_id() then
    raise exception 'not allowed: this person has signed in, so only they or the committee can change this';
  end if;
  if v_occ is not null and length(v_occ) > 60 then raise exception 'occupation is too long'; end if;
  if v_bg is not null and v_bg not in ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-') then
    raise exception 'blood group must be A+, A-, B+, B-, AB+, AB-, O+ or O-';
  end if;
  if v_so and v_occ is null then raise exception 'add an occupation before sharing it'; end if;
  if v_bg is null then v_sb := false; end if;
  if v_sb then
    if v_p.age is null or v_p.age < 18 then raise exception 'only people aged 18 or over can be listed as blood donors: add their age first'; end if;
    if v_p.phone is null and not exists (select 1 from person_phones where person_id = v_p.id) then
      raise exception 'add a phone number for this person before listing them as a blood donor';
    end if;
  end if;

  update people set occupation = v_occ, blood_group = v_bg, share_occupation = v_so, share_blood_donor = v_sb
   where id = v_p.id;

  perform log_action('member_profile_set', 'people', v_p.id::text, jsonb_build_object(
    'house_no', v_p.house_no, 'by_admin', v_admin,
    'before', jsonb_build_object('occupation', v_p.occupation, 'blood_group', v_p.blood_group,
                                 'share_occupation', v_p.share_occupation, 'share_blood_donor', v_p.share_blood_donor),
    'after', jsonb_build_object('occupation', v_occ, 'blood_group', v_bg, 'share_occupation', v_so, 'share_blood_donor', v_sb)));
end $$;

-- ---------------------------------------------------------------- directory
-- Same list as before (name, door, opted-in phone) plus occupation and blood group for people who opted in. Anyone who
-- opted in is listed even if not yet confirmed, because the opt-in is the consent; a person hidden from the directory
-- never is. A blood donor shows a phone number (their own or the first on file), since a donor list needs one.
drop function directory();
create function directory()
returns table (house_no text, full_name text, phone text, occupation text, blood_group text)
language sql stable security definer set search_path = public as $$
  select p.house_no, p.full_name,
    case
      when p.share_blood_donor and p.blood_group is not null and p.age >= 18
        then coalesce(p.phone, (select pp.number from person_phones pp where pp.person_id = p.id order by pp.created_at limit 1))
      when p.show_phone then p.phone
    end,
    case when p.share_occupation then p.occupation end,
    case when p.share_blood_donor and p.age >= 18 then p.blood_group end
  from people p
  where (is_verified_resident() or is_admin())
    and p.house_no is not null and not p.hidden_from_directory
    and ((p.confirmed and exists (select 1 from household_memberships hm where hm.person_id = p.id and hm.valid_to is null))
         or p.share_occupation or p.share_blood_donor)
  order by p.house_no, p.full_name;
$$;

revoke execute on function directory(), member_profiles(text), set_member_profile(uuid, text, text, boolean, boolean) from public, anon;
grant execute on function directory(), member_profiles(text), set_member_profile(uuid, text, text, boolean, boolean) to authenticated;

-- ---------------------------------------------------------------- add_household_member: a household can add at most 20 people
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

revoke execute on function add_household_member(text, text, int, text, text, text, text, text) from public, anon;
grant execute on function add_household_member(text, text, int, text, text, text, text, text) to authenticated;
