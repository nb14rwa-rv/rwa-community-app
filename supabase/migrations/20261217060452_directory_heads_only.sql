-- Directory lists only each door's head of family (confirmed house_heads row), plus anyone who opted in to the skills or
-- blood-donor listing. Phone shows only when the person turned show_phone on (default off). The head can hide themselves
-- (hidden_from_directory) and show their phone from Family details; an adult in the household may do it for a head with no
-- login, as with occupation and blood group. Never public.

create or replace function directory()
returns table (house_no text, full_name text, phone text, occupation text, blood_group text)
language sql stable security definer set search_path = public as $$
  select p.house_no, p.full_name,
    case
      when p.share_blood_donor and p.blood_group is not null and (p.age is null or p.age >= 18)
        then coalesce(p.phone, (select pp.number from person_phones pp where pp.person_id = p.id order by pp.created_at limit 1))
      when p.show_phone then p.phone
    end,
    case when p.share_occupation then p.occupation end,
    case when p.share_blood_donor and (p.age is null or p.age >= 18) then p.blood_group end
  from people p
  where (is_verified_resident() or is_admin())
    and p.house_no is not null and not p.hidden_from_directory
    and (exists (select 1 from house_heads hh where hh.person_id = p.id and hh.house_no = p.house_no and hh.confirmed)
         or p.share_occupation or p.share_blood_donor)
  order by p.house_no, p.full_name;
$$;

-- The two directory switches for everyone on a door, for that household and admins only.
create function directory_visibility(p_house_no text)
returns table (person_id uuid, hidden boolean, show_phone boolean)
language sql stable security definer set search_path = public as $$
  select p.id, p.hidden_from_directory, p.show_phone
  from people p
  where p.house_no = p_house_no and (is_admin() or p_house_no in (select my_house_nos()));
$$;

create function set_directory_visibility(p_person_id uuid, p_hidden boolean, p_show_phone boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_admin boolean := is_admin();
  v_p people;
  v_hidden boolean := coalesce(p_hidden, false);
  v_show boolean := coalesce(p_show_phone, false) and not coalesce(p_hidden, false);
begin
  select * into v_p from people where id = p_person_id for update;
  if not found or v_p.house_no is null then raise exception 'person not found'; end if;
  if not (v_admin or v_p.house_no in (select my_house_nos())) then
    raise exception 'not allowed: you can only edit people on your own door';
  end if;
  if not v_admin and v_p.user_id is not null and v_p.id is distinct from my_person_id() then
    raise exception 'not allowed: this person has signed in, so only they or the committee can change this';
  end if;
  if v_show and v_p.phone is null then raise exception 'add a phone number for this person before showing it'; end if;

  update people set hidden_from_directory = v_hidden, show_phone = v_show where id = v_p.id;

  perform log_action('directory_visibility_set', 'people', v_p.id::text, jsonb_build_object(
    'house_no', v_p.house_no, 'by_admin', v_admin,
    'before', jsonb_build_object('hidden', v_p.hidden_from_directory, 'show_phone', v_p.show_phone),
    'after', jsonb_build_object('hidden', v_hidden, 'show_phone', v_show)));
end $$;

revoke execute on function directory(), directory_visibility(text), set_directory_visibility(uuid, boolean, boolean) from public, anon;
grant execute on function directory(), directory_visibility(text), set_directory_visibility(uuid, boolean, boolean) to authenticated;
