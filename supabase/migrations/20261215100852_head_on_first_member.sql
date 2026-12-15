-- The first person an admin adds to an empty door becomes its head of family (confirmed, source committee), so a new
-- door or a new owner shows a name on the Households list instead of "No name listed".
create or replace function add_household_member(
  p_house_no text, p_full_name text, p_age int default null, p_gender text default null,
  p_relative_type text default null, p_relative_name text default null, p_phone text default null,
  p_rwa_role text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_admin boolean := is_admin();
  v_name text := regexp_replace(btrim(coalesce(p_full_name, '')), '\s+', ' ', 'g');
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_id uuid;
  v_first boolean;
  v_head_set boolean := false;
begin
  if not (v_admin or p_house_no in (select my_house_nos())) then
    raise exception 'not allowed: you can only add people to your own door';
  end if;
  if not exists (select 1 from houses where house_no = p_house_no) then raise exception 'unknown door'; end if;
  if v_name = '' then raise exception 'name is required'; end if;
  if length(v_name) > 100 then raise exception 'name is too long'; end if;
  if p_age is not null and (p_age < 0 or p_age > 130) then raise exception 'age must be between 0 and 130'; end if;
  if p_gender is not null and p_gender not in ('M', 'F', 'O') then raise exception 'gender must be M, F or O'; end if;
  if p_relative_type is not null and length(p_relative_type) > 30 then raise exception 'relationship is too long'; end if;
  if p_relative_name is not null and length(p_relative_name) > 100 then raise exception 'relative name is too long'; end if;
  if v_phone <> '' and length(v_phone) not between 10 and 13 then raise exception 'phone number looks wrong'; end if;
  if p_rwa_role is not null and not v_admin then raise exception 'not allowed: only admins register RWA members'; end if;
  if p_rwa_role is not null and p_rwa_role not in ('owner', 'tenant') then raise exception 'role must be owner or tenant'; end if;
  if exists (select 1 from people where house_no = p_house_no and lower(full_name) = lower(v_name)) then
    raise exception 'this door already has a person with that name';
  end if;

  v_first := not exists (select 1 from people where house_no = p_house_no);

  insert into people (house_no, full_name, age, gender, relative_type, relative_name, source, confirmed)
  values (p_house_no, v_name, p_age, p_gender, nullif(btrim(p_relative_type), ''), nullif(btrim(p_relative_name), ''), 'self', false)
  returning id into v_id;

  if v_phone <> '' then
    insert into person_phones (person_id, number, share_with_household) values (v_id, v_phone, true);
  end if;
  if p_rwa_role is not null then perform admin_add_new_member(v_id, p_rwa_role); end if;

  -- The first person an admin puts on an empty door is its head of family, so the Households list shows a name.
  -- A resident's add never sets a head: a head's name is shown publicly, so only the committee confirms one.
  if v_admin and v_first and not exists (select 1 from house_heads where house_no = p_house_no and confirmed) then
    insert into house_heads (house_no, person_id, source, confirmed) values (p_house_no, v_id, 'committee', true)
    on conflict (house_no) do update set person_id = excluded.person_id, source = 'committee', confirmed = true;
    v_head_set := true;
  end if;

  perform log_action('household_member_added', 'people', v_id::text,
                     jsonb_build_object('house_no', p_house_no, 'by_admin', v_admin, 'rwa_role', p_rwa_role, 'made_head', v_head_set));
  return v_id;
end $$;


revoke execute on function add_household_member(text, text, int, text, text, text, text, text) from public, anon;
grant execute on function add_household_member(text, text, int, text, text, text, text, text) to authenticated;
