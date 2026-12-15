-- Business directory v2 (design: docs/superpowers/specs/2026-12-15-business-directory-and-whatsapp-design.md).
-- Resident submissions now wait for an admin to approve them. A listing can have an address and a door number,
-- and no person at all (an admin-added shop, or one imported from the local business list).
-- Writes still go only through the functions below; the table itself stays admin-only under RLS.

-- ---------------------------------------------------------------- columns
alter table business_listings
  add column status text not null default 'approved' check (status in ('pending', 'approved', 'rejected')),
  add column address text check (address is null or char_length(address) <= 200),
  add column door_no text references houses (house_no),
  add column website text check (website is null or website ~* '^https?://'),
  alter column person_id drop not null,
  alter column description drop not null,
  alter column contact_phone drop not null;   -- the length/format checks still apply to non-null values

alter table business_listings drop constraint business_listings_category_check;
alter table business_listings add constraint business_listings_category_check check (category in (
  'doctor', 'dentist', 'physiotherapy', 'lawyer', 'chartered_accountant', 'software_it', 'architect_civil',
  'interior_design', 'electrician', 'plumber', 'carpenter', 'painter', 'mechanic', 'appliance_repair',
  'photographer', 'tutor', 'yoga_fitness', 'beautician', 'catering_food', 'event_planning', 'real_estate',
  'insurance_finance', 'transport', 'pet_care', 'travel_courier', 'store_supermarket', 'academy_classes',
  'astrology', 'building_materials', 'other'));

create index on business_listings (status) where status = 'pending';

-- ---------------------------------------------------------------- replace the functions whose shape changes
drop function save_listing(uuid, uuid, text, text, text, text, text);
drop function person_listings(uuid);
drop function list_services(text, text);

-- ---------------------------------------------------------------- save_listing
-- Residents: own listing only, address + door + phone required, always lands as pending (an edit of an approved
-- listing goes back to pending). Admins: any person or none, door/phone optional, new rows are approved at once,
-- edits keep the current status.
create function save_listing(
  p_id uuid, p_person_id uuid, p_category text, p_business_name text, p_description text,
  p_address text, p_door_no text, p_contact_phone text, p_website text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_admin boolean := is_admin();
  v_person uuid;
  v_phone text := nullif(regexp_replace(coalesce(p_contact_phone, ''), '\D', '', 'g'), '');
  v_door text := nullif(upper(regexp_replace(coalesce(p_door_no, ''), '\s', '', 'g')), '');
  v_id uuid := p_id;
begin
  if not (v_admin or is_verified_resident()) then raise exception 'not allowed: residents only'; end if;

  if v_id is not null then
    select person_id into v_person from business_listings where id = v_id for update;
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
    if nullif(btrim(coalesce(p_address, '')), '') is null then raise exception 'enter the business address'; end if;
    if v_door is null then raise exception 'enter your door number'; end if;
    if v_phone is null then raise exception 'enter a valid contact phone number'; end if;
  end if;
  if v_person is not null then
    perform 1 from people where id = v_person;
    if not found then raise exception 'person not found'; end if;
  end if;

  if v_door is not null then
    perform 1 from houses where house_no = v_door;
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

-- ---------------------------------------------------------------- set_listing_status (admin moderation)
create function set_listing_status(p_id uuid, p_status text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not allowed: admins only'; end if;
  if p_status not in ('approved', 'rejected') then raise exception 'status must be approved or rejected'; end if;
  update business_listings set status = p_status, updated_at = now() where id = p_id;
  if not found then raise exception 'listing not found'; end if;
  perform log_action(case when p_status = 'approved' then 'listing_approved' else 'listing_rejected' end,
                     'business_listings', p_id::text);
end $$;

-- ---------------------------------------------------------------- pending_listings (admin queue)
create function pending_listings()
returns table (id uuid, category text, business_name text, address text, door_no text, contact_phone text,
               submitted_by text, submitter_house text, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not is_admin() then raise exception 'not allowed: admins only'; end if;
  return query
    select bl.id, bl.category, bl.business_name, bl.address, bl.door_no, bl.contact_phone,
           p.full_name, p.house_no, bl.created_at
      from business_listings bl
      left join people p on p.id = bl.person_id
     where bl.status = 'pending'
     order by bl.created_at;
end $$;

-- ---------------------------------------------------------------- reads
-- One person's listings (all statuses): the person themselves or an admin.
create function person_listings(p_person_id uuid)
returns table (id uuid, category text, business_name text, description text, service_area text, address text,
               door_no text, contact_phone text, website text, hidden boolean, status text)
language sql stable security definer set search_path = public as $$
  select bl.id, bl.category, bl.business_name, bl.description, bl.service_area, bl.address, bl.door_no,
         bl.contact_phone, bl.website, bl.hidden, bl.status
    from business_listings bl
   where bl.person_id = p_person_id
     and (is_admin() or (is_verified_resident() and p_person_id = my_person_id()))
   order by bl.created_at;
$$;

-- The directory. Residents see approved, visible listings (of people who have not hidden themselves) plus their own
-- pending ones; admins see everything, flagged. Never returns anything to anon or unverified users.
create function list_services(p_category text default null, p_q text default null)
returns table (id uuid, person_id uuid, category text, business_name text, description text, address text,
               door_no text, contact_phone text, website text, owner_name text, house_no text, hidden boolean,
               status text)
language sql stable security definer set search_path = public as $$
  select bl.id, bl.person_id, bl.category, bl.business_name, bl.description, bl.address, bl.door_no,
         bl.contact_phone, bl.website, p.full_name, coalesce(bl.door_no, p.house_no), bl.hidden, bl.status
    from business_listings bl
    left join people p on p.id = bl.person_id
   where (is_admin() or is_verified_resident())
     and (is_admin()
          or (bl.status = 'approved' and not bl.hidden and (p.id is null or not p.hidden_from_directory))
          or (bl.status = 'pending' and bl.person_id is not null and bl.person_id = my_person_id()))
     and (p_category is null or bl.category = p_category)
     and (p_q is null or btrim(p_q) = ''
          or bl.business_name ilike '%' || btrim(p_q) || '%'
          or bl.description ilike '%' || btrim(p_q) || '%'
          or bl.address ilike '%' || btrim(p_q) || '%'
          or p.full_name ilike '%' || btrim(p_q) || '%')
   order by bl.category, bl.business_name
   limit 500;
$$;

-- ---------------------------------------------------------------- grants
revoke execute on function save_listing(uuid, uuid, text, text, text, text, text, text, text),
  set_listing_status(uuid, text), pending_listings(), person_listings(uuid), list_services(text, text)
  from public, anon;
grant execute on function save_listing(uuid, uuid, text, text, text, text, text, text, text),
  set_listing_status(uuid, text), pending_listings(), person_listings(uuid), list_services(text, text)
  to authenticated;
