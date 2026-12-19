-- Date of birth replaces the typed age. Spec: docs/superpowers/specs/2026-12-19-date-of-birth-design.md.
-- people.age and household_change_requests.age are dropped; age is always person_age(dob). Rows that had an age get
-- dob = 1 Jan of (2026 - age) and dob_estimated = true (the roll's ages are as of its 2026 revision), so the app shows
-- "about 1984" until someone enters the real date. Visibility is unchanged from age: the person, their household, admins.
-- Rename this file to the version Supabase records when it is applied.

-- ---------------------------------------------------------------- columns
alter table people
  add column dob date check (dob is null or dob >= date '1890-01-01'),
  add column dob_estimated boolean not null default false;
alter table household_change_requests
  add column dob date check (dob is null or dob >= date '1890-01-01'),
  add column dob_estimated boolean not null default false;

-- ---------------------------------------------------------------- helpers
-- A roll age becomes 1 Jan of (year - age). Used here once and by seed.sql from scripts/build-seed.mjs; never by the API.
create function roll_age_to_dob(p_age int, p_year int default 2026)
returns date language sql immutable as $$
  select case when p_age is null then null else make_date(p_year - p_age, 1, 1) end
$$;
revoke execute on function roll_age_to_dob(int, int) from public, anon, authenticated;

-- Completed years on p_on (default today in India: Supabase runs in UTC, so now()::date would lag 5.5 hours each day).
-- A 29 Feb birthday passes on 1 Mar in a non-leap year.
create function person_age(p_dob date, p_on date default (now() at time zone 'Asia/Kolkata')::date)
returns int language sql stable as $$
  select case when p_dob is null then null else extract(year from age(p_on, p_dob))::int end
$$;
revoke execute on function person_age(date, date) from public, anon;
grant execute on function person_age(date, date) to authenticated;

create function assert_valid_dob(p_dob date)
returns void language plpgsql stable as $$
declare v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if p_dob is null then return; end if;
  if p_dob > v_today then raise exception 'date of birth cannot be in the future'; end if;
  if p_dob < (v_today - interval '130 years')::date then raise exception 'date of birth is too far back'; end if;
end $$;
revoke execute on function assert_valid_dob(date) from public, anon;
grant execute on function assert_valid_dob(date) to authenticated;

-- ---------------------------------------------------------------- backfill, then drop age
update people set dob = roll_age_to_dob(age), dob_estimated = true where age is not null;
update household_change_requests set dob = roll_age_to_dob(age), dob_estimated = true where age is not null;

-- Old signatures go first: new argument types would otherwise create overloads next to them.
drop function add_household_member(text, text, int, text, text, text, text, text);
drop function edit_household_member(uuid, text, int, text, text, text);
drop function request_household_change(text, text, uuid, text, int, text, text, text, text);
drop function pending_household_changes();
drop function household_detail(text);

alter table people drop column age;
alter table household_change_requests drop column age;

-- Residents never wrote dob directly (the app goes through edit_household_member), so it is not in the column grant.
-- Dropping the column removed age from the existing grant; nothing to re-grant.

-- ---------------------------------------------------------------- household_detail
create function household_detail(p_house_no text)
returns table (person_id uuid, full_name text, is_head boolean, confirmed boolean, age int, dob date, dob_estimated boolean,
               gender text, relative_type text, relative_name text, phones text[])
language sql stable security definer set search_path = public as $$
  with v as (
    select is_admin() as adm,
           (p_house_no in (select my_house_nos())) as mem,
           (is_admin() or p_house_no in (select my_house_nos())) as ok
  )
  select p.id, p.full_name, (hh.person_id is not null), p.confirmed,
    case when v.adm or v.mem then person_age(p.dob) end,
    case when v.adm or v.mem then p.dob end,
    case when v.adm or v.mem then p.dob_estimated end,
    case when v.adm or v.mem then p.gender end,
    case when v.adm or v.mem then p.relative_type end,
    case when v.adm or v.mem then p.relative_name end,
    array(select u.n from (
        select p.phone as n where p.phone is not null and (v.adm or p.show_phone)
        union
        select pp.number from person_phones pp
          where pp.person_id = p.id
            and (v.adm or pp.show_in_directory or (v.mem and pp.share_with_household))
      ) u order by u.n)
  from v
  cross join people p
  left join house_heads hh on hh.house_no = p.house_no and hh.person_id = p.id and hh.confirmed
  where v.ok and p.house_no = p_house_no
  order by (hh.person_id is not null) desc,
           case when v.adm or v.mem then person_age(p.dob) end desc nulls last,
           p.full_name;
$$;
revoke execute on function household_detail(text) from public, anon;
grant execute on function household_detail(text) to authenticated;

-- ---------------------------------------------------------------- add / edit a household member
create function add_household_member(
  p_house_no text, p_full_name text, p_dob date default null, p_dob_estimated boolean default false,
  p_gender text default null, p_relative_type text default null, p_relative_name text default null,
  p_phone text default null, p_rwa_role text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_admin boolean := is_admin();
  v_name text := regexp_replace(btrim(coalesce(p_full_name, '')), '\s+', ' ', 'g');
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_est boolean := coalesce(p_dob_estimated, false) and p_dob is not null;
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
  perform assert_valid_dob(p_dob);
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

  insert into people (house_no, full_name, dob, dob_estimated, gender, relative_type, relative_name, source, confirmed)
  values (p_house_no, v_name, p_dob, v_est, p_gender, nullif(btrim(p_relative_type), ''), nullif(btrim(p_relative_name), ''), 'self', false)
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

create function edit_household_member(
  p_person_id uuid, p_full_name text, p_dob date default null, p_dob_estimated boolean default false,
  p_gender text default null, p_relative_type text default null, p_relative_name text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_admin boolean := is_admin();
  v_p people;
  v_name text := regexp_replace(btrim(coalesce(p_full_name, '')), '\s+', ' ', 'g');
  v_est boolean := coalesce(p_dob_estimated, false) and p_dob is not null;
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
  perform assert_valid_dob(p_dob);
  if p_gender is not null and p_gender not in ('M', 'F', 'O') then raise exception 'gender must be M, F or O'; end if;
  if p_relative_type is not null and length(p_relative_type) > 30 then raise exception 'relationship is too long'; end if;
  if p_relative_name is not null and length(p_relative_name) > 100 then raise exception 'relative name is too long'; end if;
  if exists (select 1 from people where house_no = v_p.house_no and lower(full_name) = lower(v_name) and id <> v_p.id) then
    raise exception 'this door already has a person with that name';
  end if;

  update people set full_name = v_name, dob = p_dob, dob_estimated = v_est, gender = p_gender,
         relative_type = nullif(btrim(p_relative_type), ''), relative_name = nullif(btrim(p_relative_name), '')
   where id = v_p.id;

  perform log_action('household_member_edited', 'people', v_p.id::text, jsonb_build_object(
    'house_no', v_p.house_no, 'by_admin', v_admin,
    'before', jsonb_build_object('name', v_p.full_name, 'dob', v_p.dob, 'dob_estimated', v_p.dob_estimated, 'gender', v_p.gender,
                                 'relative_type', v_p.relative_type, 'relative_name', v_p.relative_name),
    'after', jsonb_build_object('name', v_name, 'dob', p_dob, 'dob_estimated', v_est, 'gender', p_gender,
                                'relative_type', nullif(btrim(p_relative_type), ''), 'relative_name', nullif(btrim(p_relative_name), ''))));
end $$;

-- ---------------------------------------------------------------- change requests
create function request_household_change(
  p_house_no text, p_kind text, p_person_id uuid default null, p_full_name text default null,
  p_dob date default null, p_dob_estimated boolean default false, p_gender text default null,
  p_relative_type text default null, p_relative_name text default null, p_phone text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_name text := regexp_replace(btrim(coalesce(p_full_name, '')), '\s+', ' ', 'g');
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_est boolean := coalesce(p_dob_estimated, false) and p_dob is not null;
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
    perform assert_valid_dob(p_dob);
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
    insert into household_change_requests (house_no, kind, full_name, dob, dob_estimated, gender, relative_type, relative_name, phone, requested_by)
    values (p_house_no, 'add', v_name, p_dob, v_est, p_gender, nullif(btrim(p_relative_type), ''), nullif(btrim(p_relative_name), ''),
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
      perform add_household_member(v_r.house_no, v_r.full_name, v_r.dob, v_r.dob_estimated, v_r.gender, v_r.relative_type,
                                   v_r.relative_name, v_r.phone, null);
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

create function pending_household_changes()
returns table (id uuid, house_no text, kind text, full_name text, age int, gender text, relative_type text,
               relative_name text, phone text, requested_at timestamptz, is_head boolean, is_member boolean)
language sql stable security definer set search_path = public as $$
  select r.id, r.house_no, r.kind, r.full_name, person_age(r.dob), r.gender, r.relative_type, r.relative_name, r.phone, r.requested_at,
         r.kind = 'remove' and exists (select 1 from house_heads h where h.person_id = r.person_id),
         r.kind = 'remove' and exists (select 1 from rwa_memberships m where m.person_id = r.person_id and m.ended_on is null)
  from household_change_requests r
  where r.status = 'pending' and is_admin()
  order by r.requested_at;
$$;

-- ---------------------------------------------------------------- blood-donor rules and the Directory, now from dob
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
  if v_sb and v_p.dob is not null and person_age(v_p.dob) < 18 then
    raise exception 'people under 18 cannot be listed as blood donors';
  end if;

  update people set occupation = v_occ, blood_group = v_bg, share_occupation = v_so, share_blood_donor = v_sb
   where id = v_p.id;

  perform log_action('member_profile_set', 'people', v_p.id::text, jsonb_build_object(
    'house_no', v_p.house_no, 'by_admin', v_admin,
    'before', jsonb_build_object('occupation', v_p.occupation, 'blood_group', v_p.blood_group,
                                 'share_occupation', v_p.share_occupation, 'share_blood_donor', v_p.share_blood_donor),
    'after', jsonb_build_object('occupation', v_occ, 'blood_group', v_bg, 'share_occupation', v_so, 'share_blood_donor', v_sb)));
end $$;

create or replace function directory()
returns table (house_no text, full_name text, phone text, occupation text, blood_group text)
language sql stable security definer set search_path = public as $$
  select p.house_no, p.full_name,
    case
      when p.share_blood_donor and p.blood_group is not null and (p.dob is null or person_age(p.dob) >= 18)
        then coalesce(p.phone, (select pp.number from person_phones pp where pp.person_id = p.id order by pp.created_at limit 1))
      when p.show_phone then p.phone
    end,
    case when p.share_occupation then p.occupation end,
    case when p.share_blood_donor and (p.dob is null or person_age(p.dob) >= 18) then p.blood_group end
  from people p
  where (is_verified_resident() or is_admin())
    and p.house_no is not null and not p.hidden_from_directory
    and (exists (select 1 from house_heads hh where hh.person_id = p.id and hh.house_no = p.house_no and hh.confirmed)
         or p.share_occupation or p.share_blood_donor)
  order by p.house_no, p.full_name;
$$;

-- ---------------------------------------------------------------- grants for the recreated functions
revoke execute on function add_household_member(text, text, date, boolean, text, text, text, text, text) from public, anon;
revoke execute on function edit_household_member(uuid, text, date, boolean, text, text, text) from public, anon;
revoke execute on function request_household_change(text, text, uuid, text, date, boolean, text, text, text, text) from public, anon;
revoke execute on function pending_household_changes() from public, anon;
grant execute on function add_household_member(text, text, date, boolean, text, text, text, text, text) to authenticated;
grant execute on function edit_household_member(uuid, text, date, boolean, text, text, text) to authenticated;
grant execute on function request_household_change(text, text, uuid, text, date, boolean, text, text, text, text) to authenticated;
grant execute on function pending_household_changes() to authenticated;
