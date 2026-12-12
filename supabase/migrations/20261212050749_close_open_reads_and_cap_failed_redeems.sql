-- Close the two open reads and cap failed-redeem audit rows.
-- Spec: docs/superpowers/specs/2026-12-12-invite-link-signin-design.md (an unlinked signed-in user sees
-- nothing but the public pages).
--
-- 1. houses and committee_roles were readable by any signed-in user (using (true)). The app reads both only
--    through SECURITY DEFINER functions, so narrowing the policies changes nothing for it:
--    houses: admins, auditors, and the caller's own household's sites.
--    committee_roles: admins, auditors, and verified residents.
-- 2. redeem_invite logged every failure. Any signed-in session could loop it and fill audit_log (free tier:
--    500 MB). After 20 failures by one account in an hour, further failures return false without a row.
--    Everything else in the function is unchanged.

-- ---------------------------------------------------------------- 1. reads
drop policy houses_read on houses;
create policy houses_read on houses for select to authenticated
  using (is_admin() or is_auditor() or house_no in (select my_house_nos()));

drop policy committee_read on committee_roles;
create policy committee_read on committee_roles for select to authenticated
  using (is_admin() or is_auditor() or is_verified_resident());

-- ---------------------------------------------------------------- 2. failed-redeem cap
create index audit_log_actor_action_at on audit_log (actor, action, at);

-- Same body as 20261212091000_person_invites.sql plus the cap in the failure branch.
create or replace function redeem_invite(p_token text)
returns boolean language plpgsql security definer set search_path = public, extensions as $$
declare
  v_uid uuid := auth.uid();
  v_inv person_invites;
  v_person people;
  v_has_membership boolean;
  v_reason text;
begin
  -- Row lock: of two concurrent redeems of one token, the second waits, then sees redeemed_at set.
  select * into v_inv from person_invites
   where token_hash = encode(digest(trim(coalesce(p_token, '')), 'sha256'), 'hex')
   for update;

  if not found then v_reason := 'unknown';
  elsif v_inv.revoked_at is not null then v_reason := 'revoked';
  elsif v_inv.redeemed_at is not null then v_reason := 'redeemed';
  elsif v_inv.expires_at <= now() then v_reason := 'expired';
  elsif v_uid is null then v_reason := 'no_session';
  elsif exists (select 1 from people where user_id = v_uid) then v_reason := 'caller_already_linked';
  end if;

  if v_reason is null then
    select * into v_person from people where id = v_inv.person_id for update;
    if v_person.user_id is not null then
      v_reason := 'person_already_linked';
    else
      select exists (select 1 from household_memberships where person_id = v_person.id and valid_to is null)
        into v_has_membership;
      if not v_has_membership and (v_inv.role is null or v_person.house_no is null) then
        v_reason := 'no_household';  -- membership ended or house cleared since issue
      end if;
    end if;
  end if;

  if v_reason is null then
    begin
      update people set user_id = v_uid, confirmed = true where id = v_person.id;
    exception when unique_violation then
      v_reason := 'caller_already_linked';  -- a concurrent redeem linked this account first
    end;
  end if;

  if v_reason is not null then
    -- Cap: 20 logged failures per account per hour; beyond that, fail without writing an audit row.
    if (select count(*) from audit_log
         where actor = auth.uid() and action = 'invite_redeem_failed' and at > now() - interval '1 hour') >= 20 then
      return false;
    end if;
    perform log_action('invite_redeem_failed', 'person_invites', v_inv.id::text,
                       jsonb_build_object('reason', v_reason));
    return false;
  end if;

  if v_has_membership then
    -- Reuse the current membership; the admin who issued the invite vouches for it.
    update household_memberships set verified_by = v_inv.issued_by, verified_at = now()
     where person_id = v_person.id and valid_to is null and verified_at is null;
  else
    insert into household_memberships (house_no, person_id, role, verified_by, verified_at)
    values (v_person.house_no, v_person.id, v_inv.role, v_inv.issued_by, now());
  end if;

  update person_invites set redeemed_at = now(), redeemed_by = v_uid where id = v_inv.id;
  perform log_action('invite_redeemed', 'person_invites', v_inv.id::text,
                     jsonb_build_object('person_id', v_person.id));
  return true;
end $$;

-- create or replace keeps the existing grants; restate them so this file stands on its own.
revoke execute on function redeem_invite(text) from public, anon, authenticated;
grant execute on function redeem_invite(text) to authenticated;
