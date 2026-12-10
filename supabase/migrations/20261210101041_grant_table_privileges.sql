-- This Supabase project's default privileges give anon/authenticated/service_role no SELECT/INSERT/
-- UPDATE/DELETE on tables created in public (only truncate/references/trigger/maintain), and the
-- earlier migrations granted none. Without these grants every direct table access from the app fails
-- with "permission denied", whatever the RLS policies say.
--
-- Row-level security stays the gate: signed-in users get table privileges and the policies decide the
-- rows. anon gets nothing. New tables need their own explicit grant in the migration that creates them.
grant select, insert, update, delete on
  houses, house_invites, people, household_memberships, rwa_memberships, committee_roles,
  house_claims, fee_rates, fee_charges, payments, notices, audit_log
to authenticated;

-- Residents may edit only their own contact and privacy fields, never house, source or confirmation.
-- (Re-asserted here because the table-wide UPDATE above would otherwise widen it.)
revoke update on people from authenticated;
grant update (full_name, age, gender, relative_type, relative_name, phone, show_phone, hidden_from_directory)
  on people to authenticated;
