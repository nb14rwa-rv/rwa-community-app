-- Bound audit_log row size. claim_house logs the caller-supplied house number on a wrong code,
-- so without a cap one request could write a multi-megabyte row into the 500 MB free-plan database.
create or replace function log_action(p_action text, p_table text, p_id text, p_detail jsonb default null)
returns void language sql security definer set search_path = public as $$
  insert into audit_log (actor, action, target_table, target_id, detail)
  values (
    auth.uid(),
    left(p_action, 64),
    left(p_table, 64),
    left(p_id, 64),
    case when pg_column_size(p_detail) > 2000 then jsonb_build_object('truncated', true) else p_detail end
  );
$$;

-- log_action is an internal helper, called only from other security-definer functions (which run as the owner).
-- Without this, any signed-in user could call it directly and forge or spam audit rows.
revoke execute on function log_action(text, text, text, jsonb) from public, anon, authenticated;
