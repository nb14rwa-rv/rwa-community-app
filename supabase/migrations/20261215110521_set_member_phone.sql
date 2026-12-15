-- Set or replace one person's mobile number, shared with their household (the same flag add_household_member uses).
-- Same rule as edit_household_member: an admin, or a resident of the person's door; a person who has signed in can only be
-- changed by themselves or an admin. It only ever touches the household-shared mobile row, so imported numbers are kept.
-- Pass an empty number to remove the household-shared mobile. The audit row keeps the last four digits only.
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
  elsif v_row is null then
    insert into person_phones (person_id, number, share_with_household) values (v_p.id, v_phone, true);
  else
    update person_phones set number = v_phone, updated_at = now() where id = v_row;
  end if;

  perform log_action('member_phone_set', 'people', v_p.id::text, jsonb_build_object(
    'house_no', v_p.house_no, 'by_admin', v_admin, 'removed', v_phone = '',
    'last4', case when v_phone = '' then null else right(v_phone, 4) end));
end $$;

revoke execute on function set_member_phone(uuid, text) from public, anon;
grant execute on function set_member_phone(uuid, text) to authenticated;
