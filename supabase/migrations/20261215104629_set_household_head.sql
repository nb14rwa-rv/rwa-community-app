-- An admin sets or changes a door's head of family. The head's first name and surname initial are what the public door
-- lookup shows, so only admins change it. The person must be on that door. Writes an audit row with the old and new head.
create or replace function set_household_head(p_house_no text, p_person_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_old uuid;
begin
  if not is_admin() then raise exception 'not allowed: admins only'; end if;
  if not exists (select 1 from houses where house_no = p_house_no) then raise exception 'unknown door'; end if;
  if not exists (select 1 from people where id = p_person_id and house_no = p_house_no) then
    raise exception 'that person is not on this door';
  end if;
  select person_id into v_old from house_heads where house_no = p_house_no;

  insert into house_heads (house_no, person_id, source, confirmed) values (p_house_no, p_person_id, 'committee', true)
  on conflict (house_no) do update set person_id = excluded.person_id, source = 'committee', confirmed = true;

  perform log_action('household_head_set', 'house_heads', p_house_no,
                     jsonb_build_object('house_no', p_house_no, 'old_person', v_old, 'new_person', p_person_id));
end $$;

revoke execute on function set_household_head(text, uuid) from public, anon;
grant execute on function set_household_head(text, uuid) to authenticated;
