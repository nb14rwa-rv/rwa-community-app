-- RWA tab files: pictures on office bearers, events and notices; Word and Excel allowed beside PDF for audit reports;
-- several files per financial year (report, balance sheet...). Spec: docs/superpowers/specs/2026-12-17-rwa-tab-design.md
-- Pictures live in a private bucket like the audit reports (signed-in verified residents and admins read, admins write).

alter table office_bearers add column image_path text;
alter table events add column image_path text;
alter table notices add column image_path text;

alter table audit_reports drop constraint audit_reports_fy_year_key;

update storage.buckets set allowed_mime_types = array[
  'application/pdf', 'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
] where id = 'audit-reports';

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('rwa-images', 'rwa-images', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy rwa_images_read on storage.objects for select to authenticated
  using (bucket_id = 'rwa-images' and (is_admin() or is_verified_resident()));
create policy rwa_images_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'rwa-images' and is_admin());
create policy rwa_images_update on storage.objects for update to authenticated
  using (bucket_id = 'rwa-images' and is_admin()) with check (bucket_id = 'rwa-images' and is_admin());
create policy rwa_images_delete on storage.objects for delete to authenticated
  using (bucket_id = 'rwa-images' and is_admin());
