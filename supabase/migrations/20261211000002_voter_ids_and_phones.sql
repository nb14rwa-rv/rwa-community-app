-- Migration B: voter-ID capability (maker-checker), voter IDs, phone numbers.
-- Voter IDs are readable and writable only by an in-term admin who holds an approved 'voter_ids' capability.

-- ---------------------------------------------------------------- admin_capabilities
create table admin_capabilities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  capability text not null check (capability in ('voter_ids')),
  proposed_by uuid,
  approved_by uuid,
  approved_at timestamptz,
  unique (user_id, capability),
  check (approved_by is null or approved_by <> proposed_by)
);

-- True only for a signed-in admin (approved, in-term, not auditor) with an approved row.
-- Term-aware on purpose: the capability row alone is never enough.
create or replace function has_capability(p_capability text) returns boolean
language sql stable security definer set search_path = public as $$
  select is_admin() and exists (
    select 1 from admin_capabilities
    where user_id = auth.uid() and capability = p_capability and approved_by is not null
  );
$$;

-- Maker-checker: a second admin approves a proposed capability.
create or replace function approve_capability(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare c admin_capabilities;
begin
  if not is_admin() then raise exception 'admins only'; end if;
  select * into c from admin_capabilities where id = p_id for update;
  if not found then raise exception 'capability not found'; end if;
  if c.approved_by is not null then raise exception 'capability already approved'; end if;
  if c.proposed_by is not distinct from auth.uid() then raise exception 'you proposed it; a second admin must approve'; end if;
  if c.user_id = auth.uid() then raise exception 'you cannot approve a capability for yourself'; end if;
  update admin_capabilities set approved_by = auth.uid(), approved_at = now() where id = p_id;
  perform log_action('capability_approved', 'admin_capabilities', p_id::text,
    jsonb_build_object('user_id', c.user_id, 'capability', c.capability));
end $$;

revoke execute on function has_capability(text), approve_capability(uuid) from public, anon;
grant execute on function has_capability(text), approve_capability(uuid) to authenticated;

alter table admin_capabilities enable row level security;
create policy admin_capabilities_read on admin_capabilities for select to authenticated using (is_admin());
create policy admin_capabilities_propose on admin_capabilities for insert to authenticated
  with check (is_admin() and proposed_by = auth.uid() and approved_by is null);
grant select, insert, update, delete on admin_capabilities to authenticated;

-- ---------------------------------------------------------------- person_identifiers
create table person_identifiers (
  person_id uuid primary key references people on delete cascade,
  voter_id text not null unique check (voter_id <> ''),
  origin text not null check (origin in ('roll_pdf', 'user_supplied')),
  created_at timestamptz not null default now()
);

create or replace function person_identifiers_normalise() returns trigger
language plpgsql set search_path = public as $$
begin
  new.voter_id := upper(regexp_replace(new.voter_id, '\s', '', 'g'));
  return new;
end $$;

create trigger person_identifiers_normalise before insert or update on person_identifiers
  for each row execute function person_identifiers_normalise();

alter table person_identifiers enable row level security;
create policy person_identifiers_cap on person_identifiers for all to authenticated
  using (has_capability('voter_ids')) with check (has_capability('voter_ids'));
grant select, insert, update, delete on person_identifiers to authenticated;

-- ---------------------------------------------------------------- person_phones
-- Admin-only for now; the resident-facing policies arrive with the profile work.
create table person_phones (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references people on delete cascade,
  number text not null,
  label text not null default 'mobile' check (label in ('mobile', 'home', 'work', 'other')),
  show_in_directory boolean not null default false,
  share_with_household boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table person_phones enable row level security;
create policy person_phones_admin on person_phones for all to authenticated
  using (is_admin()) with check (is_admin());
grant select, insert, update, delete on person_phones to authenticated;
