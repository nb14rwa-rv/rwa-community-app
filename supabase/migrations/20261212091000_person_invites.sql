-- Person invites: an admin issues a single-use link or QR for one person; redeeming it links the caller's
-- auth.uid() to that person and gives them a verified household membership.
-- Spec: docs/superpowers/specs/2026-12-12-invite-link-signin-design.md
--
-- Write policy: issue/revoke/unlink/list are admin-only (is_admin() rechecked inside each function).
-- redeem_invite is the one non-admin write; its authorisation is the admin-issued single-use token, and it
-- touches only the person the admin chose. invite_preview is the only function anon may call.
-- The raw token is never stored or logged: only its sha256 hex (same convention as house_invites).

-- ---------------------------------------------------------------- table
create table person_invites (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references people on delete cascade,
  token_hash text not null unique,               -- sha256 hex of the token
  channel text not null check (channel in ('link', 'qr')),
  role household_role,                           -- used only if the person has no current membership at redeem
  expires_at timestamptz not null,
  issued_by uuid references auth.users on delete set null,
  issued_at timestamptz not null default now(),
  redeemed_at timestamptz,
  redeemed_by uuid references auth.users on delete set null,
  revoked_at timestamptz,
  revoked_by uuid references auth.users on delete set null,
  check (redeemed_at is null or revoked_at is null)
);
-- At most one invite per person that is neither redeemed nor revoked (expiry cannot be in an index
-- predicate; issue_invite revokes every unredeemed, unrevoked invite, expired or not, before inserting).
create unique index one_live_invite_per_person on person_invites (person_id)
  where redeemed_at is null and revoked_at is null;

alter table person_invites enable row level security;
create policy person_invites_admin_read on person_invites for select to authenticated using (is_admin());
-- Read only, and only for authenticated: all writes go through the SECURITY DEFINER functions below.
-- (revoke all first: the project's default privileges would otherwise leave truncate etc. on the table.)
revoke all on person_invites from public, anon, authenticated;
grant select on person_invites to authenticated;

-- ---------------------------------------------------------------- issue
-- Returns the raw token exactly once. The admin client builds https://nb14-rwa.pages.dev/join#<token>.
create or replace function issue_invite(p_person_id uuid, p_channel text, p_role household_role default null)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare
  v_person people;
  v_token text;
  v_id uuid;
  v_expires timestamptz;
  v_old uuid;
begin
  if not is_admin() then raise exception 'not allowed: admins only'; end if;
  if p_channel is null or p_channel not in ('link', 'qr') then
    raise exception 'channel must be link or qr';
  end if;

  -- Lock the person: serialises against a concurrent issue, redeem or unlink for the same person.
  select * into v_person from people where id = p_person_id for update;
  if not found then raise exception 'person not found'; end if;
  if v_person.user_id is not null then raise exception 'person is already linked to an account'; end if;

  if not exists (select 1 from household_memberships where person_id = p_person_id and valid_to is null) then
    if p_role is null then raise exception 'person has no household membership: choose a role'; end if;
    if v_person.house_no is null then raise exception 'person has no house number: set it before inviting'; end if;
  end if;

  -- Reissue revokes the previous invite(s).
  for v_old in
    update person_invites set revoked_at = now(), revoked_by = auth.uid()
     where person_id = p_person_id and redeemed_at is null and revoked_at is null
    returning id
  loop
    perform log_action('invite_revoked', 'person_invites', v_old::text,
                       jsonb_build_object('person_id', p_person_id, 'reason', 'reissued'));
  end loop;

  v_token := translate(encode(gen_random_bytes(16), 'base64'), '+/=', '-_');
  v_expires := now() + case p_channel when 'qr' then interval '15 minutes' else interval '7 days' end;
  insert into person_invites (person_id, token_hash, channel, role, expires_at, issued_by, issued_at)
  values (p_person_id, encode(digest(v_token, 'sha256'), 'hex'), p_channel, p_role, v_expires, auth.uid(), now())
  returning id into v_id;

  perform log_action('invite_issued', 'person_invites', v_id::text,
                     jsonb_build_object('person_id', p_person_id, 'channel', p_channel, 'role', p_role,
                                        'expires_at', v_expires));
  return v_token;
end $$;

-- ---------------------------------------------------------------- preview (anon)
-- One row (first name, surname initial, door) for a live token; zero rows for unknown, expired, redeemed or
-- revoked tokens, or a person linked since issue. Same empty result for every cause.
create or replace function invite_preview(p_token text)
returns table (first_name text, surname_initial text, house_no text)
language sql stable security definer set search_path = public, extensions as $$
  select s.parts[1],
         case when cardinality(s.parts) > 1 then upper(left(s.parts[cardinality(s.parts)], 1)) else '' end,
         coalesce(p.house_no,
                  (select hm.house_no from household_memberships hm
                    where hm.person_id = p.id and hm.valid_to is null
                    order by hm.valid_from desc limit 1))
  from person_invites i
  join people p on p.id = i.person_id
  cross join lateral (select regexp_split_to_array(trim(p.full_name), '\s+') as parts) s
  where i.token_hash = encode(digest(trim(coalesce(p_token, '')), 'sha256'), 'hex')
    and i.redeemed_at is null
    and i.revoked_at is null
    and i.expires_at > now()
    and p.user_id is null;
$$;

-- ---------------------------------------------------------------- redeem (authenticated)
-- true = linked. false = invalid for any reason; never raises for a bad token, so the
-- invite_redeem_failed audit row (reason only, never the token) is not rolled back.
-- Never sets is_primary_contact.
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

-- ---------------------------------------------------------------- revoke (admin)
create or replace function revoke_invite(p_invite_id uuid)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare v_person uuid;
begin
  if not is_admin() then raise exception 'not allowed: admins only'; end if;
  update person_invites set revoked_at = now(), revoked_by = auth.uid()
   where id = p_invite_id and redeemed_at is null and revoked_at is null
  returning person_id into v_person;
  if not found then raise exception 'invite not found or no longer live'; end if;
  perform log_action('invite_revoked', 'person_invites', p_invite_id::text,
                     jsonb_build_object('person_id', v_person, 'reason', 'revoked'));
end $$;

-- ---------------------------------------------------------------- unlink (admin)
-- Recovery path: clears people.user_id, keeps the household membership, and revokes any live invite for the
-- person (one issued before they were linked some other way). The admin then issues a new invite.
create or replace function unlink_person(p_person_id uuid)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare v_old uuid; v_inv uuid;
begin
  if not is_admin() then raise exception 'not allowed: admins only'; end if;
  select user_id into v_old from people where id = p_person_id for update;
  if not found then raise exception 'person not found'; end if;
  if v_old is null then raise exception 'person is not linked to an account'; end if;
  update people set user_id = null where id = p_person_id;
  for v_inv in
    update person_invites set revoked_at = now(), revoked_by = auth.uid()
     where person_id = p_person_id and redeemed_at is null and revoked_at is null
    returning id
  loop
    perform log_action('invite_revoked', 'person_invites', v_inv::text,
                       jsonb_build_object('person_id', p_person_id, 'reason', 'unlinked'));
  end loop;
  perform log_action('person_unlinked', 'people', p_person_id::text, jsonb_build_object('user_id', v_old));
end $$;

-- ---------------------------------------------------------------- list (admin)
-- One row per person with the status of their latest invite: none, sent, redeemed, expired, revoked.
create or replace function list_person_invites(p_house_no text default null)
returns table (person_id uuid, full_name text, house_no text, linked boolean, invite_id uuid, channel text,
               status text, expires_at timestamptz, redeemed_at timestamptz)
language plpgsql stable security definer set search_path = public, extensions as $$
#variable_conflict use_column
begin
  if not is_admin() then raise exception 'not allowed: admins only'; end if;
  return query
  select p.id, p.full_name, p.house_no, p.user_id is not null, i.id, i.channel,
         case when i.id is null then 'none'
              when i.redeemed_at is not null then 'redeemed'
              when i.revoked_at is not null then 'revoked'
              when i.expires_at <= now() then 'expired'
              else 'sent' end,
         i.expires_at, i.redeemed_at
  from people p
  left join lateral (
    select pi.id, pi.channel, pi.expires_at, pi.redeemed_at, pi.revoked_at
    from person_invites pi where pi.person_id = p.id
    order by pi.issued_at desc, pi.id
    limit 1
  ) i on true
  where p_house_no is null or p.house_no = p_house_no
  order by p.house_no, p.full_name;
end $$;

-- ---------------------------------------------------------------- grants
revoke execute on function
  issue_invite(uuid, text, household_role), invite_preview(text), redeem_invite(text),
  revoke_invite(uuid), unlink_person(uuid), list_person_invites(text)
from public, anon, authenticated;

grant execute on function invite_preview(text) to anon, authenticated;
grant execute on function redeem_invite(text) to authenticated;
grant execute on function
  issue_invite(uuid, text, household_role), revoke_invite(uuid), unlink_person(uuid), list_person_invites(text)
to authenticated;
