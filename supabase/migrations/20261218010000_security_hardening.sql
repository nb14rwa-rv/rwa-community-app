-- Security hardening: invite-code throttling, no anonymous database access.

-- ------------------------------------------------------------ 1. Throttle wrong invite codes
-- Five wrong codes per account per hour, then locked out until the oldest ages out.
-- Locked-out attempts are NOT logged, so a script can't grow audit_log (and the free 500 MB database).
create index if not exists audit_bad_claims_idx on audit_log (actor, at) where action = 'claim_bad_code';

-- search_path includes `extensions` because Supabase installs pgcrypto there, not in public.
-- On plain Postgres (tests) the missing schema is simply ignored.
create or replace function claim_house(p_house_no text, p_code text, p_role household_role, p_full_name text, p_phone text default null)
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;

  if (select count(*) from audit_log
      where actor = auth.uid() and action = 'claim_bad_code' and at > now() - interval '1 hour') >= 5 then
    raise exception 'too many wrong attempts, try again in an hour';
  end if;

  if not exists (
    select 1 from house_invites
    where house_no = p_house_no
      and code_hash = encode(digest(upper(trim(p_code)), 'sha256'), 'hex')
  ) then
    -- Return null instead of raising: an exception would roll back this log row,
    -- and the throttle above counts these rows. The client treats null as "wrong code".
    perform log_action('claim_bad_code', 'houses', p_house_no);
    return null;
  end if;

  insert into house_claims (user_id, house_no, claimed_role, full_name, phone)
  values (auth.uid(), p_house_no, p_role, p_full_name, p_phone)
  returning id into v_id;
  perform log_action('claim_created', 'house_claims', v_id::text);
  return v_id;
end $$;

-- ------------------------------------------------------------ 2. No anonymous access
-- Supabase grants `anon` table and function access by default, leaving RLS as the only barrier.
-- Signed-out visitors need nothing from the database (sign-in is Google OAuth).
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;

alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on sequences from anon;
alter default privileges in schema public revoke execute on functions from public, anon;
alter default privileges in schema public grant execute on functions to authenticated;

-- The GitHub keep-alive workflow needs one query that works while signed out.
create or replace function ping() returns integer
language sql stable security invoker as $$ select 1 $$;
grant execute on function ping() to anon, authenticated;
