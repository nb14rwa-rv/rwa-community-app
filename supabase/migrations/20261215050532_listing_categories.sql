-- Categories move from a fixed list to a table (design: docs/superpowers/specs/2026-12-16-listing-categories-design.md).
-- Admins add categories directly; a resident can suggest one with a listing and it waits for an admin's approval.
-- Names that differ only by case, spacing or punctuation are the same category.

create function category_norm(t text) returns text
language sql immutable as $$ select regexp_replace(lower(coalesce(t, '')), '[^a-z0-9]', '', 'g') $$;

create table listing_categories (
  slug text primary key check (slug ~ '^[a-z][a-z0-9_]{1,39}$'),
  label text not null check (char_length(btrim(label)) between 2 and 40),
  status text not null default 'approved' check (status in ('approved', 'pending')),
  sort_order int not null default 1000,
  created_by uuid references auth.users,
  created_at timestamptz not null default now()
);
create unique index listing_categories_norm_key on listing_categories (category_norm(label));

alter table listing_categories enable row level security;
create policy listing_categories_admin on listing_categories for all to authenticated
  using (is_admin()) with check (is_admin());
grant select, insert, update, delete on listing_categories to authenticated;

insert into listing_categories (slug, label, sort_order) values
  ('doctor', 'Doctor', 10),
  ('dentist', 'Dentist', 20),
  ('physiotherapy', 'Physiotherapy', 30),
  ('lawyer', 'Lawyer', 40),
  ('chartered_accountant', 'Chartered accountant', 50),
  ('software_it', 'Software / IT', 60),
  ('architect_civil', 'Architect / civil', 70),
  ('interior_design', 'Interior design', 80),
  ('electrician', 'Electrician', 90),
  ('plumber', 'Plumber', 100),
  ('carpenter', 'Carpenter', 110),
  ('painter', 'Painter', 120),
  ('mechanic', 'Mechanic', 130),
  ('appliance_repair', 'Appliance repair', 140),
  ('photographer', 'Photographer', 150),
  ('tutor', 'Tutor', 160),
  ('yoga_fitness', 'Yoga / fitness', 170),
  ('beautician', 'Beautician', 180),
  ('catering_food', 'Catering / food', 190),
  ('event_planning', 'Event planning', 200),
  ('real_estate', 'Real estate', 210),
  ('insurance_finance', 'Insurance / finance', 220),
  ('transport', 'Transport', 230),
  ('pet_care', 'Pet care', 240),
  ('travel_courier', 'Travel / courier', 250),
  ('store_supermarket', 'Store / supermarket', 260),
  ('academy_classes', 'Academy / classes', 270),
  ('astrology', 'Astrology', 280),
  ('building_materials', 'Building materials', 290),
  ('dry_cleaning', 'Dry cleaning', 300),
  ('solar', 'Solar', 310),
  ('other', 'Other', 9999);

alter table business_listings drop constraint business_listings_category_check;
alter table business_listings add constraint business_listings_category_fkey
  foreign key (category) references listing_categories (slug) on update cascade;

-- Internal: find a category by its normalised name or create it. Not callable by clients.
create function make_category(p_label text, p_status text) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_label text := btrim(coalesce(p_label, ''));
  v_slug text;
  v_status text;
  v_base text;
  v_n int := 1;
begin
  if category_norm(v_label) = '' then raise exception 'enter a category name'; end if;
  select slug, status into v_slug, v_status from listing_categories where category_norm(label) = category_norm(v_label);
  if found then
    if p_status = 'approved' and v_status = 'pending' then
      update listing_categories set status = 'approved' where slug = v_slug;
      perform log_action('category_approved', 'listing_categories', v_slug);
    end if;
    return v_slug;
  end if;
  v_base := trim(both '_' from regexp_replace(lower(v_label), '[^a-z0-9]+', '_', 'g'));
  if v_base !~ '^[a-z]' then v_base := 'c_' || v_base; end if;
  v_base := left(v_base, 36);
  v_slug := v_base;
  while exists (select 1 from listing_categories where slug = v_slug) loop
    v_n := v_n + 1; v_slug := v_base || '_' || v_n;
  end loop;
  insert into listing_categories (slug, label, status, created_by) values (v_slug, v_label, p_status, auth.uid());
  perform log_action(case when p_status = 'approved' then 'category_added' else 'category_suggested' end,
                     'listing_categories', v_slug);
  return v_slug;
end $$;

-- Internal: drop a pending category once no live (non-rejected) listing uses it; rejected ones fall back to other.
create function prune_pending_category(p_slug text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_slug is null then return; end if;
  if exists (select 1 from listing_categories where slug = p_slug and status = 'pending')
     and not exists (select 1 from business_listings where category = p_slug and status <> 'rejected') then
    update business_listings set category = 'other' where category = p_slug;
    delete from listing_categories where slug = p_slug;
  end if;
end $$;

create function add_category(p_label text) returns text
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not allowed: admins only'; end if;
  return make_category(p_label, 'approved');
end $$;

create function list_categories()
returns table (slug text, label text, status text)
language sql stable security definer set search_path = public as $$
  select c.slug, c.label, c.status
    from listing_categories c
   where (is_admin() or is_verified_resident()) and (c.status = 'approved' or is_admin())
   order by c.sort_order, c.label;
$$;

-- save_listing gains p_new_category (a category name to find or create).
drop function save_listing(uuid, uuid, text, text, text, text, text, text, text);
create function save_listing(
  p_id uuid, p_person_id uuid, p_category text, p_business_name text, p_description text,
  p_address text, p_door_no text, p_contact_phone text, p_website text, p_new_category text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_admin boolean := is_admin();
  v_person uuid;
  v_phone text := nullif(regexp_replace(coalesce(p_contact_phone, ''), '\D', '', 'g'), '');
  v_door text := nullif(upper(regexp_replace(coalesce(p_door_no, ''), '\s', '', 'g')), '');
  v_id uuid := p_id;
  v_status text;
  v_category text := p_category;
  v_old_cat text;
begin
  if not (v_admin or is_verified_resident()) then raise exception 'not allowed: residents only'; end if;

  if v_id is not null then
    select person_id, status, category into v_person, v_status, v_old_cat from business_listings where id = v_id for update;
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

  if nullif(btrim(coalesce(p_new_category, '')), '') is not null then
    v_category := make_category(p_new_category, case when v_admin then 'approved' else 'pending' end);
  end if;

  if v_id is null then
    if v_person is not null and
       (select count(*) from business_listings where person_id = v_person and status <> 'rejected') >= 3 then
      raise exception 'at most 3 listings per person';
    end if;
    insert into business_listings (person_id, category, business_name, description, address, door_no, contact_phone,
                                   website, status, created_by)
    values (v_person, v_category, btrim(p_business_name), nullif(btrim(coalesce(p_description, '')), ''),
            nullif(btrim(coalesce(p_address, '')), ''), v_door, v_phone, nullif(btrim(coalesce(p_website, '')), ''),
            case when v_admin then 'approved' else 'pending' end, auth.uid())
    returning id into v_id;
    perform log_action('listing_created', 'business_listings', v_id::text,
                       jsonb_build_object('person_id', v_person, 'category', v_category,
                                          'status', case when v_admin then 'approved' else 'pending' end));
  else
    update business_listings
       set category = v_category, business_name = btrim(p_business_name),
           description = nullif(btrim(coalesce(p_description, '')), ''),
           address = nullif(btrim(coalesce(p_address, '')), ''), door_no = v_door, contact_phone = v_phone,
           website = nullif(btrim(coalesce(p_website, '')), ''),
           status = case when v_admin then status else 'pending' end,
           updated_at = now()
     where id = v_id;
    perform log_action('listing_updated', 'business_listings', v_id::text,
                       jsonb_build_object('person_id', v_person, 'category', v_category));
    if v_old_cat is distinct from v_category then perform prune_pending_category(v_old_cat); end if;
  end if;
  return v_id;
end $$;


-- Approving a listing approves its pending category; rejecting one removes a pending category nobody else uses.
create or replace function set_listing_status(p_id uuid, p_status text)
returns void language plpgsql security definer set search_path = public as $$
declare v_cat text;
begin
  if not is_admin() then raise exception 'not allowed: admins only'; end if;
  if p_status not in ('approved', 'rejected') then raise exception 'status must be approved or rejected'; end if;
  select category into v_cat from business_listings where id = p_id for update;
  if not found then raise exception 'listing not found'; end if;
  update business_listings set status = p_status, updated_at = now() where id = p_id;
  if p_status = 'approved' then
    update listing_categories set status = 'approved' where slug = v_cat and status = 'pending';
  else
    perform prune_pending_category(v_cat);
  end if;
  perform log_action(case when p_status = 'approved' then 'listing_approved' else 'listing_rejected' end,
                     'business_listings', p_id::text);
end $$;

create or replace function delete_listing(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_person uuid; v_cat text;
begin
  if not (is_admin() or is_verified_resident()) then raise exception 'not allowed: residents only'; end if;
  select person_id, category into v_person, v_cat from business_listings where id = p_id;
  if not found then raise exception 'listing not found'; end if;
  if not is_admin() and v_person is distinct from my_person_id() then
    raise exception 'not allowed: you can only edit your own listings';
  end if;
  delete from business_listings where id = p_id;
  perform log_action('listing_deleted', 'business_listings', p_id::text, jsonb_build_object('person_id', v_person));
  perform prune_pending_category(v_cat);
end $$;

drop function pending_listings();
create function pending_listings()
returns table (id uuid, category text, business_name text, description text, address text, door_no text,
               contact_phone text, website text, hidden boolean, submitted_by text, submitter_house text,
               created_at timestamptz, category_label text, category_pending boolean)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not is_admin() then raise exception 'not allowed: admins only'; end if;
  return query
    select bl.id, bl.category, bl.business_name, bl.description, bl.address, bl.door_no, bl.contact_phone,
           bl.website, bl.hidden, p.full_name, p.house_no, bl.created_at, c.label, c.status = 'pending'
      from business_listings bl
      join listing_categories c on c.slug = bl.category
      left join people p on p.id = bl.person_id
     where bl.status = 'pending'
     order by bl.created_at;
end $$;

revoke execute on function category_norm(text), make_category(text, text), prune_pending_category(text), add_category(text), list_categories(),
  save_listing(uuid, uuid, text, text, text, text, text, text, text, text), set_listing_status(uuid, text),
  pending_listings() from public, anon;
grant execute on function category_norm(text), add_category(text), list_categories(),
  save_listing(uuid, uuid, text, text, text, text, text, text, text, text), set_listing_status(uuid, text),
  pending_listings() to authenticated;
revoke execute on function make_category(text, text), prune_pending_category(text) from authenticated;
