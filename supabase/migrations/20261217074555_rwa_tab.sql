-- RWA tab: office bearers, events, audit reports (PDFs in a private bucket). Spec: docs/superpowers/specs/2026-12-17-rwa-tab-design.md
-- Read: admins and verified residents. Write: admins only. Notices already exist (initial schema) with the same rules.

create table office_bearers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  designation text not null check (btrim(designation) <> ''),
  phone text,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create table events (
  id uuid primary key default gen_random_uuid(),
  title text not null check (btrim(title) <> ''),
  starts_on date not null,
  place text,
  note text,
  created_at timestamptz not null default now()
);

create table audit_reports (
  id uuid primary key default gen_random_uuid(),
  fy_year int not null unique check (fy_year between 2000 and 2100),   -- start year of the financial year
  title text not null check (btrim(title) <> ''),
  storage_path text not null,
  created_at timestamptz not null default now()
);

alter table office_bearers enable row level security;
alter table events enable row level security;
alter table audit_reports enable row level security;

create policy office_bearers_read on office_bearers for select to authenticated using (is_admin() or is_verified_resident());
create policy office_bearers_admin on office_bearers for all to authenticated using (is_admin()) with check (is_admin());
create policy events_read on events for select to authenticated using (is_admin() or is_verified_resident());
create policy events_admin on events for all to authenticated using (is_admin()) with check (is_admin());
create policy audit_reports_read on audit_reports for select to authenticated using (is_admin() or is_verified_resident());
create policy audit_reports_admin on audit_reports for all to authenticated using (is_admin()) with check (is_admin());

grant select, insert, update, delete on office_bearers, events, audit_reports to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('audit-reports', 'audit-reports', false, 5242880, array['application/pdf'])
on conflict (id) do nothing;

create policy audit_reports_files_read on storage.objects for select to authenticated
  using (bucket_id = 'audit-reports' and (is_admin() or is_verified_resident()));
create policy audit_reports_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'audit-reports' and is_admin());
create policy audit_reports_files_update on storage.objects for update to authenticated
  using (bucket_id = 'audit-reports' and is_admin()) with check (bucket_id = 'audit-reports' and is_admin());
create policy audit_reports_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'audit-reports' and is_admin());
