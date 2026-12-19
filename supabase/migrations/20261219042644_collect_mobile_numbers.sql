-- Collect and refresh mobile numbers (see docs/superpowers/specs/2026-12-19-collect-mobile-numbers-design.md).
-- "Has a number" = any person_phones row (imported ones included) or the old single people.phone column.
-- Each person with a number is asked once to confirm it (phone_confirmed_at null), then every 6 months.
-- "Not now" hides the Home banner for 30 days (phone_snoozed_until). Both dates are written only by the functions below.

alter table people add column phone_confirmed_at timestamptz;
alter table people add column phone_snoozed_until timestamptz;

-- ---------------------------------------------------------------- the number to show or prefill
-- A household-shared mobile row first, else the most recently updated row, else the old people.phone. Internal only.
create function person_phone_number(p_person_id uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select pp.number from person_phones pp
      where pp.person_id = p_person_id and pp.label = 'mobile' and pp.share_with_household
      order by pp.updated_at desc, pp.created_at desc limit 1),
    (select pp.number from person_phones pp
      where pp.person_id = p_person_id
      order by pp.updated_at desc, pp.created_at desc limit 1),
    (select p.phone from people p where p.id = p_person_id));
$$;
revoke execute on function person_phone_number(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- phone_status
-- Admin, or a resident of the person's door. The full number goes only to an admin or the person themself; anyone else
-- on the door gets the last four digits. can_edit mirrors set_member_phone: a person who has signed in is editable
-- only by themself or an admin.
create function phone_status(p_person_id uuid)
returns table (has_number boolean, number text, last4 text, confirmed_at timestamptz, can_edit boolean)
language plpgsql stable security definer set search_path = public as $$
declare
  v_admin boolean := is_admin();
  v_p people;
  v_num text;
begin
  select * into v_p from people where id = p_person_id;
  if not found or v_p.house_no is null then raise exception 'person not found'; end if;
  if not (v_admin or v_p.house_no in (select my_house_nos())) then
    raise exception 'not allowed: you can only see people on your own door';
  end if;
  v_num := person_phone_number(v_p.id);
  return query select
    v_num is not null,
    case when v_admin or v_p.id = my_person_id() then v_num end,
    nullif(right(regexp_replace(coalesce(v_num, ''), '\D', '', 'g'), 4), ''),
    v_p.phone_confirmed_at,
    v_admin or v_p.user_id is null or v_p.id = my_person_id();
end $$;
revoke execute on function phone_status(uuid) from public, anon;
grant execute on function phone_status(uuid) to authenticated;

-- ---------------------------------------------------------------- my_phone_prompt
-- What the Home banner should ask the signed-in person: 'add' (no number) or 'confirm' (never confirmed, or over six months
-- ago). No row when snoozed, up to date, or the caller has no person on a door.
create function my_phone_prompt() returns table (person_id uuid, kind text, number text)
language sql stable security definer set search_path = public as $$
  select p.id,
         case when person_phone_number(p.id) is null then 'add' else 'confirm' end,
         person_phone_number(p.id)
  from people p
  where p.id = my_person_id() and p.house_no is not null
    and (p.phone_snoozed_until is null or p.phone_snoozed_until <= now())
    and (person_phone_number(p.id) is null
         or p.phone_confirmed_at is null or p.phone_confirmed_at < now() - interval '6 months');
$$;
revoke execute on function my_phone_prompt() from public, anon;
grant execute on function my_phone_prompt() to authenticated;

-- ---------------------------------------------------------------- confirm_member_phone
-- Same who-may-edit rule as set_member_phone. The audit row keeps the last four digits only.
create function confirm_member_phone(p_person_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_admin boolean := is_admin();
  v_p people;
  v_num text;
begin
  select * into v_p from people where id = p_person_id for update;
  if not found or v_p.house_no is null then raise exception 'person not found'; end if;
  if not (v_admin or v_p.house_no in (select my_house_nos())) then
    raise exception 'not allowed: you can only edit people on your own door';
  end if;
  if not v_admin and v_p.user_id is not null and v_p.id is distinct from my_person_id() then
    raise exception 'not allowed: this person has signed in, so only they or the committee can change this';
  end if;
  v_num := person_phone_number(v_p.id);
  if v_num is null then raise exception 'no number on file'; end if;
  update people set phone_confirmed_at = now() where id = v_p.id;
  perform log_action('member_phone_confirmed', 'people', v_p.id::text, jsonb_build_object(
    'house_no', v_p.house_no, 'by_admin', v_admin,
    'last4', right(regexp_replace(v_num, '\D', '', 'g'), 4)));
end $$;
revoke execute on function confirm_member_phone(uuid) from public, anon;
grant execute on function confirm_member_phone(uuid) to authenticated;

-- ---------------------------------------------------------------- snooze_phone_prompt
create function snooze_phone_prompt() returns void
language plpgsql security definer set search_path = public as $$
declare v_id uuid := my_person_id();
begin
  if v_id is null then raise exception 'no person is linked to this sign-in'; end if;
  update people set phone_snoozed_until = now() + interval '30 days' where id = v_id;
  perform log_action('phone_prompt_snoozed', 'people', v_id::text, '{}'::jsonb);
end $$;
revoke execute on function snooze_phone_prompt() from public, anon;
grant execute on function snooze_phone_prompt() to authenticated;

-- ---------------------------------------------------------------- set_member_phone: also stamp the confirmed date
-- Unchanged from 20261215110521 except for the two people updates at the end.
create or replace function set_member_phone(p_person_id uuid, p_phone text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_admin boolean := is_admin();
  v_p people;
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_row uuid;
begin
  select * into v_p from people where id = p_person_id for update;
  if not found or v_p.house_no is null then raise exception 'person not found'; end if;
  if not (v_admin or v_p.house_no in (select my_house_nos())) then
    raise exception 'not allowed: you can only edit people on your own door';
  end if;
  if not v_admin and v_p.user_id is not null and v_p.id is distinct from my_person_id() then
    raise exception 'not allowed: this person has signed in, so only they or the committee can change this';
  end if;
  if v_phone <> '' and length(v_phone) not between 10 and 13 then raise exception 'phone number looks wrong'; end if;

  select id into v_row from person_phones
   where person_id = v_p.id and label = 'mobile' and share_with_household
   order by created_at limit 1;

  if v_phone = '' then
    delete from person_phones where id = v_row;
    update people set phone_confirmed_at = null where id = v_p.id;
  elsif v_row is null then
    insert into person_phones (person_id, number, share_with_household) values (v_p.id, v_phone, true);
    update people set phone_confirmed_at = now() where id = v_p.id;
  else
    update person_phones set number = v_phone, updated_at = now() where id = v_row;
    update people set phone_confirmed_at = now() where id = v_p.id;
  end if;

  perform log_action('member_phone_set', 'people', v_p.id::text, jsonb_build_object(
    'house_no', v_p.house_no, 'by_admin', v_admin, 'removed', v_phone = '',
    'last4', case when v_phone = '' then null else right(v_phone, 4) end));
end $$;
revoke execute on function set_member_phone(uuid, text) from public, anon;
grant execute on function set_member_phone(uuid, text) to authenticated;
