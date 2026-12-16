-- Two roles replace term-bound committee designations: super admin and admin (everyone else is a member, with no row).
-- Only the super admin adds or ends admins, alone (no second-admin approval). No term dates. The auditor role is dropped.
-- Design: docs/superpowers/specs/2026-12-16-admin-roles-design.md. The super admin is set by hand, not in this file.

create table admin_grants (
  user_id uuid primary key references auth.users on delete cascade,
  is_super boolean not null default false,
  granted_by uuid references auth.users,
  granted_at timestamptz not null default now(),
  ended_at timestamptz,
  ended_by uuid references auth.users,
  check (ended_at is null or not is_super)
);
alter table admin_grants enable row level security;
grant select on admin_grants to authenticated;  -- reads only; every write goes through the functions below

-- Carry over everyone who is an admin today.
insert into admin_grants (user_id, granted_by, granted_at)
select distinct on (user_id) user_id, approved_by, coalesce(approved_at, now())
  from committee_roles
 where approved_by is not null and current_date between term_start and term_end and role <> 'auditor'
 order by user_id, approved_at;

create or replace function is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from admin_grants where user_id = auth.uid() and ended_at is null);
$$;

create function is_super_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from admin_grants where user_id = auth.uid() and ended_at is null and is_super);
$$;

-- The auditor role is gone; policies that still mention is_auditor() simply never match.
create or replace function is_auditor() returns boolean
language sql stable security definer set search_path = public as $$ select false $$;

create policy admin_grants_read on admin_grants for select to authenticated using (is_admin());

-- The old propose / approve path for committee roles is replaced. The table stays, read-only, until a later cleanup.
drop policy committee_propose on committee_roles;
drop function approve_committee_role(uuid);

-- Admins and super admin as shown on the Admin screen.
create function admin_list()
returns table (user_id uuid, email text, display_name text, is_super boolean, granted_at timestamptz)
language sql stable security definer set search_path = public as $$
  select g.user_id, u.email::text,
         (select p.full_name from people p where p.user_id = g.user_id order by p.full_name limit 1),
         g.is_super, g.granted_at
    from admin_grants g join auth.users u on u.id = g.user_id
   where is_admin() and g.ended_at is null
   order by g.is_super desc, g.granted_at;
$$;

-- Residents who have signed in and are not admins yet: the picker for "Add admin".
create function signed_in_people()
returns table (person_id uuid, full_name text, house_no text)
language sql stable security definer set search_path = public as $$
  select p.id, p.full_name, p.house_no
    from people p
   where is_super_admin() and p.user_id is not null
     and not exists (select 1 from admin_grants g where g.user_id = p.user_id and g.ended_at is null)
   order by p.house_no, p.full_name;
$$;

-- Super admin only. Pick a signed-in person, or give the email of an account that has signed in.
create function grant_admin(p_person_id uuid default null, p_email text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid;
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  if not is_super_admin() then raise exception 'not allowed: only the super admin can add admins'; end if;
  if p_person_id is not null then
    select user_id into v_user from people where id = p_person_id;
    if v_user is null then raise exception 'that person has not signed in yet'; end if;
  elsif v_email <> '' then
    select id into v_user from auth.users where lower(email) = v_email;
    if v_user is null then raise exception 'no account with that email has signed in yet'; end if;
  else
    raise exception 'pick a person or enter an email';
  end if;
  if exists (select 1 from admin_grants where user_id = v_user and ended_at is null) then
    raise exception 'that person is already an admin';
  end if;
  insert into admin_grants (user_id, granted_by) values (v_user, auth.uid())
  on conflict (user_id) do update
    set granted_by = auth.uid(), granted_at = now(), ended_at = null, ended_by = null;
  perform log_action('admin_granted', 'admin_grants', v_user::text);
  return v_user;
end $$;

-- Super admin only. The super admin themself cannot be ended from the app.
create function end_admin(p_user_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_super_admin() then raise exception 'not allowed: only the super admin can end admin access'; end if;
  if exists (select 1 from admin_grants where user_id = p_user_id and is_super) then
    raise exception 'the super admin cannot be ended here';
  end if;
  update admin_grants set ended_at = now(), ended_by = auth.uid()
   where user_id = p_user_id and ended_at is null;
  if not found then raise exception 'that person is not an admin'; end if;
  perform log_action('admin_ended', 'admin_grants', p_user_id::text);
end $$;

revoke execute on function is_super_admin(), admin_list(), signed_in_people(), grant_admin(uuid, text), end_admin(uuid)
  from public, anon;
grant execute on function is_super_admin(), admin_list(), signed_in_people(), grant_admin(uuid, text), end_admin(uuid)
  to authenticated;
