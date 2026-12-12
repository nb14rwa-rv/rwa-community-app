-- Community services directory: residents list what they do (doctor, electrician, software, ...) so neighbours can
-- find and call them first. Optional and opt-in. Visible to signed-in verified residents and admins only.
-- Writes go through the functions below: a resident edits only their own listings, any admin edits anyone's.
-- This is a deliberate, narrow exception to the admin-only-writes rule (like redeem_invite).

create table business_listings (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references people on delete cascade,
  category text not null check (category in (
    'doctor', 'dentist', 'physiotherapy', 'lawyer', 'chartered_accountant', 'software_it', 'architect_civil',
    'interior_design', 'electrician', 'plumber', 'carpenter', 'painter', 'mechanic', 'appliance_repair',
    'photographer', 'tutor', 'yoga_fitness', 'beautician', 'catering_food', 'event_planning', 'real_estate',
    'insurance_finance', 'transport', 'other')),
  business_name text not null check (char_length(business_name) between 2 and 80),
  description text not null check (char_length(description) between 5 and 300),
  service_area text check (service_area is null or char_length(service_area) <= 100),
  contact_phone text not null check (contact_phone ~ '^[0-9]{10,13}$'),
  hidden boolean not null default false,                 -- set by an admin to take a listing down
  created_by uuid references auth.users,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on business_listings (person_id);
create index on business_listings (category) where not hidden;

alter table business_listings enable row level security;
-- Only admins touch the table directly; everyone else goes through the functions (security definer).
create policy business_listings_admin on business_listings for all to authenticated
  using (is_admin()) with check (is_admin());
grant select, insert, update, delete on business_listings to authenticated;

-- ---------------------------------------------------------------- helpers
-- The person row the signed-in user is linked to, or null.
create or replace function my_person_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from people where user_id = auth.uid();
$$;

-- ---------------------------------------------------------------- save_listing
create or replace function save_listing(
  p_id uuid, p_person_id uuid, p_category text, p_business_name text, p_description text,
  p_service_area text, p_contact_phone text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_admin boolean := is_admin();
  v_person uuid;
  v_phone text := regexp_replace(coalesce(p_contact_phone, ''), '\D', '', 'g');
  v_id uuid := p_id;
begin
  if not (v_admin or is_verified_resident()) then raise exception 'not allowed: residents only'; end if;

  if v_id is not null then
    select person_id into v_person from business_listings where id = v_id for update;
    if not found then raise exception 'listing not found'; end if;
  else
    v_person := coalesce(p_person_id, my_person_id());
  end if;
  if v_person is null then raise exception 'no person to list for'; end if;
  if not v_admin and v_person is distinct from my_person_id() then
    raise exception 'not allowed: you can only edit your own listings';
  end if;
  perform 1 from people where id = v_person;
  if not found then raise exception 'person not found'; end if;

  if length(v_phone) = 10 then v_phone := '91' || v_phone; end if;
  if v_phone !~ '^[0-9]{10,13}$' then raise exception 'enter a valid contact phone number'; end if;

  if v_id is null then
    if (select count(*) from business_listings where person_id = v_person) >= 3 then
      raise exception 'at most 3 listings per person';
    end if;
    insert into business_listings (person_id, category, business_name, description, service_area, contact_phone, created_by)
    values (v_person, p_category, btrim(p_business_name), btrim(p_description), nullif(btrim(p_service_area), ''), v_phone, auth.uid())
    returning id into v_id;
    perform log_action('listing_created', 'business_listings', v_id::text,
                       jsonb_build_object('person_id', v_person, 'category', p_category));
  else
    update business_listings
       set category = p_category, business_name = btrim(p_business_name), description = btrim(p_description),
           service_area = nullif(btrim(p_service_area), ''), contact_phone = v_phone, updated_at = now()
     where id = v_id;
    perform log_action('listing_updated', 'business_listings', v_id::text,
                       jsonb_build_object('person_id', v_person, 'category', p_category));
  end if;
  return v_id;
end $$;

-- ---------------------------------------------------------------- delete_listing
create or replace function delete_listing(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_person uuid;
begin
  if not (is_admin() or is_verified_resident()) then raise exception 'not allowed: residents only'; end if;
  select person_id into v_person from business_listings where id = p_id;
  if not found then raise exception 'listing not found'; end if;
  if not is_admin() and v_person is distinct from my_person_id() then
    raise exception 'not allowed: you can only edit your own listings';
  end if;
  delete from business_listings where id = p_id;
  perform log_action('listing_deleted', 'business_listings', p_id::text, jsonb_build_object('person_id', v_person));
end $$;

-- ---------------------------------------------------------------- set_listing_hidden (admin moderation)
create or replace function set_listing_hidden(p_id uuid, p_hidden boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not allowed: admins only'; end if;
  update business_listings set hidden = coalesce(p_hidden, false), updated_at = now() where id = p_id;
  if not found then raise exception 'listing not found'; end if;
  perform log_action(case when p_hidden then 'listing_hidden' else 'listing_unhidden' end,
                     'business_listings', p_id::text);
end $$;

-- ---------------------------------------------------------------- reads
-- One person's listings (all of them, including hidden ones): the person themselves or an admin.
create or replace function person_listings(p_person_id uuid)
returns table (id uuid, category text, business_name text, description text, service_area text,
               contact_phone text, hidden boolean)
language sql stable security definer set search_path = public as $$
  select bl.id, bl.category, bl.business_name, bl.description, bl.service_area, bl.contact_phone, bl.hidden
    from business_listings bl
   where bl.person_id = p_person_id
     and (is_admin() or (is_verified_resident() and p_person_id = my_person_id()))
   order by bl.created_at;
$$;

-- The services directory. Residents see visible listings of people who have not hidden themselves from the
-- directory; admins also see hidden ones (flagged). Never returns anything to anon or unverified users.
create or replace function list_services(p_category text default null, p_q text default null)
returns table (id uuid, person_id uuid, category text, business_name text, description text, service_area text,
               contact_phone text, owner_name text, house_no text, hidden boolean)
language sql stable security definer set search_path = public as $$
  select bl.id, bl.person_id, bl.category, bl.business_name, bl.description, bl.service_area, bl.contact_phone,
         p.full_name, p.house_no, bl.hidden
    from business_listings bl
    join people p on p.id = bl.person_id
   where (is_admin() or is_verified_resident())
     and (is_admin() or (not bl.hidden and not p.hidden_from_directory))
     and (p_category is null or bl.category = p_category)
     and (p_q is null or btrim(p_q) = ''
          or bl.business_name ilike '%' || btrim(p_q) || '%'
          or bl.description ilike '%' || btrim(p_q) || '%'
          or p.full_name ilike '%' || btrim(p_q) || '%')
   order by bl.category, bl.business_name
   limit 300;
$$;

-- ---------------------------------------------------------------- grants
revoke execute on function my_person_id(), save_listing(uuid, uuid, text, text, text, text, text),
  delete_listing(uuid), set_listing_hidden(uuid, boolean), person_listings(uuid),
  list_services(text, text) from public, anon;
grant execute on function my_person_id(), save_listing(uuid, uuid, text, text, text, text, text),
  delete_listing(uuid), set_listing_hidden(uuid, boolean), person_listings(uuid),
  list_services(text, text) to authenticated;
