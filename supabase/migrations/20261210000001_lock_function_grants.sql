-- Postgres grants EXECUTE on new functions to PUBLIC by default, which exposes every
-- SECURITY DEFINER function to the anon role via /rest/v1/rpc.
-- Signed-in users keep the RPCs the app calls and the helpers that RLS policies evaluate.
-- log_action() is internal only: without this, any user could write arbitrary audit_log rows.

revoke execute on function
  is_admin(), is_auditor(), my_house_nos(), is_verified_resident(),
  claim_house(text, text, household_role, text, text),
  approve_claim(uuid, uuid),
  reject_claim(uuid, text, boolean),
  approve_committee_role(uuid),
  directory(),
  my_fee_status()
from public, anon;

grant execute on function
  is_admin(), is_auditor(), my_house_nos(), is_verified_resident(),
  claim_house(text, text, household_role, text, text),
  approve_claim(uuid, uuid),
  reject_claim(uuid, text, boolean),
  approve_committee_role(uuid),
  directory(),
  my_fee_status()
to authenticated;

revoke execute on function log_action(text, text, text, jsonb) from public, anon, authenticated;
