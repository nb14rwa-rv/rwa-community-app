-- Notices were readable by any signed-in Google account, including people who are not residents.
-- Limit reads to verified residents, admins and auditors. Writes stay admin-only (notices_admin).
drop policy notices_read on notices;
create policy notices_read on notices for select to authenticated
  using (is_admin() or is_auditor() or is_verified_resident());
