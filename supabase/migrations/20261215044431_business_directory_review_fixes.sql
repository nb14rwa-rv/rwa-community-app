-- Review fixes for business_directory: a typed door matches however the roll spells it (case, spaces, "-" or "/"),
-- a resident cannot edit a rejected listing (it would slip past the 3-listing cap), and the admin queue shows the
-- description, website and hidden flag so admins see what goes live.

create or replace function save_listing(
  p_id uuid, p_person_id uuid, p_category text, p_business_name text, p_description text,
  p_address text, p_door_no text, p_contact_phone text, p_website text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_admin boolean := is_admin();
  v_person uuid;
  v_phone text := nullif(regexp_replace(coalesce(p_contact_phone, ''), '\D', '', 'g'), '');
  v_door text := nullif(upper(regexp_replace(coalesce(p_door_no, ''), '\s', '', 'g')), '');
  v_id uuid := p_id;
  v_status text;
begin
  if not (v_admin or is_verified_resident()) then raise exception 'not allowed: residents only'; end if;

  if v_id is not null then
    select person_id, status into v_person, v_status from business_listings where id = v_id for update;
    if not found then raise exception 'listing not found'; end if;
  elsif v_admin then
    v_person := p_person_id;
  else
    v_person := coalesce(p_person_id, my_person_id());
  end if;

  if not v_admin then
    if v_person is distinct from my_person_id() then
      raise exception 'not allowed: you can only edit your own listings';
    end if;
    if v_person is null then raise exception 'no person to list for'; end if;
    if v_status = 'rejected' then raise exception 'a rejected listing cannot be edited: add a new one'; end if;
    if nullif(btrim(coalesce(p_address, '')), '') is null then raise exception 'enter the business address'; end if;
    if v_door is null then raise exception 'enter your door number'; end if;
    if v_phone is null then raise exception 'enter a valid contact phone number'; end if;
  end if;
  if v_person is not null then
    perform 1 from people where id = v_person;
    if not found then raise exception 'person not found'; end if;
  end if;

  if v_door is not null then
    -- match the way the app does: case, spaces and "-" versus "/" do not matter; store the door as the roll has it
    select h.house_no into v_door from houses h
     where replace(lower(regexp_replace(h.house_no, '\s', '', 'g')), '-', '/') = replace(lower(v_door), '-', '/')
     order by (h.house_no = v_door) desc limit 1;
    if not found then raise exception 'unknown door number'; end if;
  end if;
  if v_phone is not null then
    if length(v_phone) = 10 then v_phone := '91' || v_phone; end if;
    if v_phone !~ '^[0-9]{10,13}$' then raise exception 'enter a valid contact phone number'; end if;
  end if;

  if v_id is null then
    if v_person is not null and
       (select count(*) from business_listings where person_id = v_person and status <> 'rejected') >= 3 then
      raise exception 'at most 3 listings per person';
    end if;
    insert into business_listings (person_id, category, business_name, description, address, door_no, contact_phone,
                                   website, status, created_by)
    values (v_person, p_category, btrim(p_business_name), nullif(btrim(coalesce(p_description, '')), ''),
            nullif(btrim(coalesce(p_address, '')), ''), v_door, v_phone, nullif(btrim(coalesce(p_website, '')), ''),
            case when v_admin then 'approved' else 'pending' end, auth.uid())
    returning id into v_id;
    perform log_action('listing_created', 'business_listings', v_id::text,
                       jsonb_build_object('person_id', v_person, 'category', p_category,
                                          'status', case when v_admin then 'approved' else 'pending' end));
  else
    update business_listings
       set category = p_category, business_name = btrim(p_business_name),
           description = nullif(btrim(coalesce(p_description, '')), ''),
           address = nullif(btrim(coalesce(p_address, '')), ''), door_no = v_door, contact_phone = v_phone,
           website = nullif(btrim(coalesce(p_website, '')), ''),
           status = case when v_admin then status else 'pending' end,
           updated_at = now()
     where id = v_id;
    perform log_action('listing_updated', 'business_listings', v_id::text,
                       jsonb_build_object('person_id', v_person, 'category', p_category));
  end if;
  return v_id;
end $$;

drop function pending_listings();
create function pending_listings()
returns table (id uuid, category text, business_name text, description text, address text, door_no text,
               contact_phone text, website text, hidden boolean, submitted_by text, submitter_house text,
               created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not is_admin() then raise exception 'not allowed: admins only'; end if;
  return query
    select bl.id, bl.category, bl.business_name, bl.description, bl.address, bl.door_no, bl.contact_phone,
           bl.website, bl.hidden, p.full_name, p.house_no, bl.created_at
      from business_listings bl
      left join people p on p.id = bl.person_id
     where bl.status = 'pending'
     order by bl.created_at;
end $$;

revoke execute on function save_listing(uuid, uuid, text, text, text, text, text, text, text), pending_listings()
  from public, anon;
grant execute on function save_listing(uuid, uuid, text, text, text, text, text, text, text), pending_listings()
  to authenticated;
