-- Blood-donor opt-in no longer needs a known age or a phone number on file: many people have no age recorded, and a
-- phone can be added later. A person whose age is known to be under 18 still cannot be listed (here or in the Directory).
-- Unknown age is treated as an adult; the household's consent is the opt-in.
create or replace function set_member_profile(
  p_person_id uuid, p_occupation text, p_blood_group text,
  p_share_occupation boolean default false, p_share_blood_donor boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_admin boolean := is_admin();
  v_p people;
  v_occ text := nullif(regexp_replace(btrim(coalesce(p_occupation, '')), '\s+', ' ', 'g'), '');
  v_bg text := nullif(upper(btrim(coalesce(p_blood_group, ''))), '');
  v_so boolean := coalesce(p_share_occupation, false);
  v_sb boolean := coalesce(p_share_blood_donor, false);
begin
  select * into v_p from people where id = p_person_id for update;
  if not found or v_p.house_no is null then raise exception 'person not found'; end if;
  if not (v_admin or v_p.house_no in (select my_house_nos())) then
    raise exception 'not allowed: you can only edit people on your own door';
  end if;
  if not v_admin and v_p.user_id is not null and v_p.id is distinct from my_person_id() then
    raise exception 'not allowed: this person has signed in, so only they or the committee can change this';
  end if;
  if v_occ is not null and length(v_occ) > 60 then raise exception 'occupation is too long'; end if;
  if v_bg is not null and v_bg not in ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-') then
    raise exception 'blood group must be A+, A-, B+, B-, AB+, AB-, O+ or O-';
  end if;
  if v_so and v_occ is null then raise exception 'add an occupation before sharing it'; end if;
  if v_bg is null then v_sb := false; end if;
  if v_sb and v_p.age is not null and v_p.age < 18 then
    raise exception 'people under 18 cannot be listed as blood donors';
  end if;

  update people set occupation = v_occ, blood_group = v_bg, share_occupation = v_so, share_blood_donor = v_sb
   where id = v_p.id;

  perform log_action('member_profile_set', 'people', v_p.id::text, jsonb_build_object(
    'house_no', v_p.house_no, 'by_admin', v_admin,
    'before', jsonb_build_object('occupation', v_p.occupation, 'blood_group', v_p.blood_group,
                                 'share_occupation', v_p.share_occupation, 'share_blood_donor', v_p.share_blood_donor),
    'after', jsonb_build_object('occupation', v_occ, 'blood_group', v_bg, 'share_occupation', v_so, 'share_blood_donor', v_sb)));
end $$;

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
    and ((p.confirmed and exists (select 1 from household_memberships hm where hm.person_id = p.id and hm.valid_to is null))
         or p.share_occupation or p.share_blood_donor)
  order by p.house_no, p.full_name;
$$;


revoke execute on function set_member_profile(uuid, text, text, boolean, boolean) from public, anon;
grant execute on function set_member_profile(uuid, text, text, boolean, boolean) to authenticated;
revoke execute on function directory() from public, anon;
grant execute on function directory() to authenticated;
