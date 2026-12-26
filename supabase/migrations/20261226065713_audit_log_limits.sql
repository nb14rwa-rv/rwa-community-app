-- Bound the size of one audit_log row, so no caller-supplied text can fill the 500 MB free-plan database.
-- Same signature, so the existing revoke on log_action stays in force.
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
