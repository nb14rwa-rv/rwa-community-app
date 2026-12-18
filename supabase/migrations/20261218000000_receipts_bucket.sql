-- Private bucket for cash-receipt photos (payments.receipt_photo_path).
-- The browser compresses to about 200 KB before upload; the 1 MB cap is the server-side backstop
-- that protects the 1 GB free-plan storage quota.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('receipts', 'receipts', false, 1048576, array['image/jpeg'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- RLS on storage.objects is already enabled by Supabase (and by tests/auth-stub.sql).
-- Admins (committee, non-auditor) upload and delete; admins and auditors read. Residents get nothing.
create policy receipts_read on storage.objects for select to authenticated
  using (bucket_id = 'receipts' and (is_admin() or is_auditor()));
create policy receipts_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'receipts' and is_admin());
create policy receipts_delete on storage.objects for delete to authenticated
  using (bucket_id = 'receipts' and is_admin());
