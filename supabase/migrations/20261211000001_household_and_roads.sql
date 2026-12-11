-- Migration A: households (merged sites), roads, admin-only import info, display-only family head.

-- ---------------------------------------------------------------- houses: household_no, roads, head
alter table houses add column household_no text references houses (house_no);
update houses set household_no = house_no;
alter table houses alter column household_no set not null;

alter table houses add column main_road text;
alter table houses add column cross_road text;

-- Family head: DISPLAY ONLY. It never touches household_memberships.is_primary_contact, which is what
-- lets its holder approve other people's claims. Do not read these columns in any approval check.
alter table houses add column head_person_id uuid references people (id) on delete set null;
alter table houses add column head_source text
  check (head_source in ('registered_member', 'roll_relations', 'sole_resident', 'committee'));
alter table houses add column head_confirmed boolean not null default false;

create or replace function houses_default_household() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.household_no is null then new.household_no := new.house_no; end if;
  return new;
end $$;

create trigger houses_default_household before insert on houses
  for each row execute function houses_default_household();

-- Every site that shares a household_no with a site where the caller is a verified member.
create or replace function my_house_nos() returns setof text
language sql stable security definer set search_path = public as $$
  select h.house_no
  from houses h
  where h.household_no in (
    select mh.household_no
    from household_memberships hm
    join people p on p.id = hm.person_id
    join houses mh on mh.house_no = hm.house_no
    where p.user_id = auth.uid() and hm.valid_to is null and hm.verified_at is not null
  );
$$;

-- ---------------------------------------------------------------- RPCs
-- Merge a site into another's household (one level only), or reset it with a null target.
create or replace function set_household_no(p_house_no text, p_household_no text)
returns void language plpgsql security definer set search_path = public as $$
declare v_old text; v_new text;
begin
  if not is_admin() then raise exception 'admins only'; end if;
  select household_no into v_old from houses where house_no = p_house_no for update;
  if not found then raise exception 'house % not found', p_house_no; end if;
  v_new := coalesce(p_household_no, p_house_no);
  if v_new <> p_house_no then
    if not exists (select 1 from houses where house_no = v_new and household_no = v_new) then
      if not exists (select 1 from houses where house_no = v_new) then
        raise exception 'target house % not found', v_new;
      end if;
      raise exception 'target % is itself merged into another site; households are one level only', v_new;
    end if;
    if exists (select 1 from houses where household_no = p_house_no and house_no <> p_house_no) then
      raise exception 'house % has other sites merged into it; reset those first', p_house_no;
    end if;
  end if;
  update houses set household_no = v_new where house_no = p_house_no;
  perform log_action('household_set', 'houses', p_house_no, jsonb_build_object('from', v_old, 'to', v_new));
end $$;

-- Set (or clear with null) the family head shown for a house. Display only.
create or replace function set_house_head(p_house_no text, p_person_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_old uuid;
begin
  if not is_admin() then raise exception 'admins only'; end if;
  select head_person_id into v_old from houses where house_no = p_house_no for update;
  if not found then raise exception 'house % not found', p_house_no; end if;
  if p_person_id is null then
    update houses set head_person_id = null, head_source = null, head_confirmed = false
      where house_no = p_house_no;
  else
    if not exists (
      select 1 from people p join houses ph on ph.house_no = p.house_no
      where p.id = p_person_id
        and ph.household_no = (select household_no from houses where house_no = p_house_no)
    ) then
      raise exception 'person is not on this house or its household';
    end if;
    update houses set head_person_id = p_person_id, head_source = 'committee', head_confirmed = true
      where house_no = p_house_no;
  end if;
  perform log_action('head_set', 'houses', p_house_no,
    jsonb_build_object('from', v_old, 'to', p_person_id));
end $$;

-- Confirm every still-unconfirmed head proposed from one source. Returns how many were confirmed.
create or replace function confirm_proposed_heads(p_source text)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not is_admin() then raise exception 'admins only'; end if;
  update houses set head_confirmed = true
    where head_person_id is not null and not head_confirmed and head_source = p_source;
  get diagnostics n = row_count;
  perform log_action('heads_confirmed', 'houses', null, jsonb_build_object('source', p_source, 'count', n));
  return n;
end $$;

revoke execute on function
  set_household_no(text, text), set_house_head(text, uuid), confirm_proposed_heads(text)
from public, anon;
grant execute on function
  set_household_no(text, text), set_house_head(text, uuid), confirm_proposed_heads(text)
to authenticated;

-- ---------------------------------------------------------------- admin-only import info
create table house_import_info (
  house_no text primary key references houses on delete cascade,
  last_dues_year text,
  rwa_status text,
  rwa_members text,
  flags text
);

create table person_import_info (
  person_id uuid primary key references people on delete cascade,
  address_as_printed text,
  flags text,
  hint text
);

alter table house_import_info enable row level security;
alter table person_import_info enable row level security;

create policy house_import_info_admin on house_import_info for all to authenticated
  using (is_admin()) with check (is_admin());
create policy person_import_info_admin on person_import_info for all to authenticated
  using (is_admin()) with check (is_admin());

grant select, insert, update, delete on house_import_info, person_import_info to authenticated;
