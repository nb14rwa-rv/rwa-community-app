-- RWA community app: initial schema
-- Everything hangs off the house. People attach to a house through dated memberships.
-- Visibility rules (decided 2026-12-10):
--   * age, gender, relatives: visible to the person, their household and admins only
--   * directory: name + house number only (phone only if the person opts in)
--   * fees: residents see paid / unpaid for their own house, never amounts

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- types
create type house_status as enum ('unknown', 'occupied', 'vacant', 'disputed');
create type person_source as enum ('voter_roll_342', 'rwa_register_2022', 'self');
create type household_role as enum ('owner', 'tenant', 'member');
create type rwa_membership_type as enum ('LM', 'AM');
create type committee_role_type as enum ('president', 'vice_president', 'secretary', 'treasurer', 'committee_member', 'auditor');
create type claim_status as enum ('pending', 'approved', 'rejected', 'disputed');
create type fee_type as enum ('membership', 'subscription');
create type payment_method as enum ('upi', 'bank_transfer', 'cash');

-- ---------------------------------------------------------------- houses
create table houses (
  house_no text primary key,                 -- RWA numbering, e.g. 91A, 13-5C
  plot_no int,
  status house_status not null default 'unknown',
  rwa_register_label text,
  voter_roll_label text,
  needs_review boolean not null default false,
  review_notes text,
  verified_at timestamptz,
  created_at timestamptz not null default now()
);

-- Invite codes are kept apart from houses so no resident can ever read them.
create table house_invites (
  house_no text primary key references houses on delete cascade,
  code_hash text not null,                   -- sha256 hex of the code
  issued_at timestamptz not null default now(),
  issued_by uuid references auth.users
);

-- ---------------------------------------------------------------- people
create table people (
  id uuid primary key default gen_random_uuid(),
  house_no text references houses on delete set null,
  user_id uuid unique references auth.users on delete set null,  -- set once the person signs in
  full_name text not null,
  age int check (age between 0 and 130),
  gender text check (gender in ('M', 'F', 'O')),
  relative_type text,                        -- Father / Husband / Mother / Other, as on the roll
  relative_name text,
  phone text,
  show_phone boolean not null default false, -- directory opt-in for phone
  hidden_from_directory boolean not null default false,
  source person_source not null default 'self',
  voter_roll_serial int,
  confirmed boolean not null default false,  -- seed rows start unconfirmed
  seed_id text unique,
  created_at timestamptz not null default now()
);
create index on people (house_no);

create table household_memberships (
  id uuid primary key default gen_random_uuid(),
  house_no text not null references houses on delete cascade,
  person_id uuid not null references people on delete cascade,
  role household_role not null,
  is_primary_contact boolean not null default false,
  valid_from date not null default current_date,
  valid_to date,                             -- null = current
  verified_by uuid references auth.users,
  verified_at timestamptz
);
create index on household_memberships (house_no) where valid_to is null;
create unique index one_primary_contact_per_house
  on household_memberships (house_no) where is_primary_contact and valid_to is null;

-- RWA membership is per person. Life membership ends when the plot is sold;
-- the new owner re-registers and pays the membership fee again.
create table rwa_memberships (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references people on delete cascade,
  house_no text not null references houses on delete cascade,
  type rwa_membership_type not null,
  registered_on date,
  ended_on date
);

-- ---------------------------------------------------------------- committee
create table committee_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  role committee_role_type not null,
  term_start date not null,
  term_end date not null,
  proposed_by uuid references auth.users,
  approved_by uuid references auth.users,    -- must differ from proposed_by (maker-checker)
  approved_at timestamptz,
  check (term_end > term_start),
  check (approved_by is null or approved_by <> proposed_by)
);

-- ---------------------------------------------------------------- claims
create table house_claims (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  house_no text not null references houses on delete cascade,
  claimed_role household_role not null,
  full_name text not null,
  phone text,
  status claim_status not null default 'pending',
  reviewed_by uuid references auth.users,
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz not null default now()
);
create unique index one_open_claim_per_user on house_claims (user_id) where status = 'pending';

-- ---------------------------------------------------------------- fees
create table fee_rates (
  fee_type fee_type not null,
  year int not null,
  amount int not null check (amount >= 0),   -- rupees
  primary key (fee_type, year)
);

create table fee_charges (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references people on delete cascade,
  house_no text not null references houses on delete cascade,
  fee_type fee_type not null,
  year int not null,
  amount int not null,
  created_at timestamptz not null default now(),
  unique (person_id, fee_type, year)
);

create table payments (
  id uuid primary key default gen_random_uuid(),
  charge_id uuid references fee_charges on delete set null,  -- null until matched
  amount int not null check (amount > 0),
  method payment_method not null,
  reference text,                            -- UPI note / bank reference, e.g. RWA-91A-O-2026
  receipt_photo_path text,                   -- required for cash
  paid_on date not null,
  recorded_by uuid references auth.users,
  created_at timestamptz not null default now(),
  check (method <> 'cash' or receipt_photo_path is not null)
);

-- ---------------------------------------------------------------- notices & complaints
create table notices (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null,
  category text,
  pinned boolean not null default false,
  created_by uuid references auth.users,
  created_at timestamptz not null default now()
);

create table audit_log (
  id bigint generated always as identity primary key,
  actor uuid,
  action text not null,
  target_table text,
  target_id text,
  detail jsonb,
  at timestamptz not null default now()
);

-- ---------------------------------------------------------------- helpers
create or replace function is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from committee_roles
    where user_id = auth.uid()
      and approved_by is not null
      and current_date between term_start and term_end
      and role <> 'auditor'
  );
$$;

create or replace function is_auditor() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from committee_roles
    where user_id = auth.uid() and approved_by is not null
      and current_date between term_start and term_end and role = 'auditor'
  );
$$;

-- Houses where the signed-in user currently belongs.
create or replace function my_house_nos() returns setof text
language sql stable security definer set search_path = public as $$
  select hm.house_no
  from household_memberships hm
  join people p on p.id = hm.person_id
  where p.user_id = auth.uid() and hm.valid_to is null and hm.verified_at is not null;
$$;

create or replace function is_verified_resident() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from my_house_nos());
$$;

create or replace function log_action(p_action text, p_table text, p_id text, p_detail jsonb default null)
returns void language sql security definer set search_path = public as $$
  insert into audit_log (actor, action, target_table, target_id, detail)
  values (auth.uid(), p_action, p_table, p_id, p_detail);
$$;

-- ---------------------------------------------------------------- RPCs
-- Claim a house with the invite code the committee sent privately.
create or replace function claim_house(p_house_no text, p_code text, p_role household_role, p_full_name text, p_phone text default null)
returns uuid language plpgsql security definer set search_path = public, extensions as $$  -- extensions: Supabase installs pgcrypto there
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if not exists (
    select 1 from house_invites
    where house_no = p_house_no
      and code_hash = encode(digest(upper(trim(p_code)), 'sha256'), 'hex')
  ) then
    perform log_action('claim_bad_code', 'houses', p_house_no);
    raise exception 'house number or invite code is wrong';
  end if;
  insert into house_claims (user_id, house_no, claimed_role, full_name, phone)
  values (auth.uid(), p_house_no, p_role, p_full_name, p_phone)
  returning id into v_id;
  perform log_action('claim_created', 'house_claims', v_id::text);
  return v_id;
end $$;

-- Approve a claim. Owner claims need an admin. Tenant/member claims can be
-- approved by the house's verified primary contact or by an admin.
-- p_person_id: an existing (seed) person row to attach, or null to create one.
create or replace function approve_claim(p_claim_id uuid, p_person_id uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare c house_claims; v_person uuid; v_is_contact boolean; v_has_contact boolean;
begin
  select * into c from house_claims where id = p_claim_id and status = 'pending' for update;
  if not found then raise exception 'claim not found or already handled'; end if;

  select exists (
    select 1 from household_memberships hm join people p on p.id = hm.person_id
    where hm.house_no = c.house_no and hm.valid_to is null and hm.is_primary_contact
      and p.user_id = auth.uid()
  ) into v_is_contact;

  if not (is_admin() or (c.claimed_role <> 'owner' and v_is_contact)) then
    raise exception 'not allowed to approve this claim';
  end if;

  if p_person_id is not null then
    update people set user_id = c.user_id, confirmed = true, house_no = c.house_no,
                      phone = coalesce(c.phone, phone)
      where id = p_person_id and house_no = c.house_no and user_id is null
      returning id into v_person;
    if v_person is null then raise exception 'person row does not belong to this house or is already linked'; end if;
  else
    insert into people (house_no, user_id, full_name, phone, source, confirmed)
    values (c.house_no, c.user_id, c.full_name, c.phone, 'self', true)
    returning id into v_person;
  end if;

  select exists (select 1 from household_memberships
                 where house_no = c.house_no and valid_to is null and is_primary_contact)
    into v_has_contact;

  insert into household_memberships (house_no, person_id, role, is_primary_contact, verified_by, verified_at)
  values (c.house_no, v_person, c.claimed_role, not v_has_contact, auth.uid(), now());

  update houses set status = 'occupied', verified_at = coalesce(verified_at, now())
    where house_no = c.house_no and status in ('unknown', 'occupied');
  update house_claims set status = 'approved', reviewed_by = auth.uid(), reviewed_at = now()
    where id = p_claim_id;
  perform log_action('claim_approved', 'house_claims', p_claim_id::text);
end $$;

create or replace function reject_claim(p_claim_id uuid, p_note text, p_disputed boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare c house_claims;
begin
  if not is_admin() then raise exception 'admins only'; end if;
  update house_claims
    set status = case when p_disputed then 'disputed'::claim_status else 'rejected'::claim_status end,
        reviewed_by = auth.uid(), reviewed_at = now(), review_note = p_note
    where id = p_claim_id and status = 'pending' returning * into c;
  if not found then raise exception 'claim not found or already handled'; end if;
  if p_disputed then update houses set status = 'disputed' where house_no = c.house_no; end if;
  perform log_action(case when p_disputed then 'claim_disputed' else 'claim_rejected' end,
                     'house_claims', p_claim_id::text);
end $$;

-- Maker-checker: a second admin approves a proposed committee role.
create or replace function approve_committee_role(p_role_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'admins only'; end if;
  update committee_roles set approved_by = auth.uid(), approved_at = now()
    where id = p_role_id and approved_by is null and proposed_by <> auth.uid();
  if not found then raise exception 'role not found, already approved, or you proposed it'; end if;
  perform log_action('committee_role_approved', 'committee_roles', p_role_id::text);
end $$;

-- Resident directory: name + house only; phone only when opted in.
create or replace function directory()
returns table (house_no text, full_name text, phone text)
language sql stable security definer set search_path = public as $$
  select p.house_no, p.full_name, case when p.show_phone then p.phone end
  from people p
  join household_memberships hm on hm.person_id = p.id and hm.valid_to is null
  where (is_verified_resident() or is_admin())
    and p.confirmed and not p.hidden_from_directory
  order by p.house_no, p.full_name;
$$;

-- Fee status for the signed-in user's houses: paid or unpaid, never amounts.
create or replace function my_fee_status()
returns table (house_no text, full_name text, fee_type fee_type, year int, paid boolean)
language sql stable security definer set search_path = public as $$
  select fc.house_no, p.full_name, fc.fee_type, fc.year,
         coalesce((select sum(amount) from payments where charge_id = fc.id), 0) >= fc.amount
  from fee_charges fc join people p on p.id = fc.person_id
  where fc.house_no in (select my_house_nos())
  order by fc.year desc, p.full_name;
$$;

-- ---------------------------------------------------------------- row-level security
alter table houses enable row level security;
alter table house_invites enable row level security;
alter table people enable row level security;
alter table household_memberships enable row level security;
alter table rwa_memberships enable row level security;
alter table committee_roles enable row level security;
alter table house_claims enable row level security;
alter table fee_rates enable row level security;
alter table fee_charges enable row level security;
alter table payments enable row level security;
alter table notices enable row level security;
alter table audit_log enable row level security;

-- Houses: any signed-in user may see house numbers and status (needed to claim).
create policy houses_read on houses for select to authenticated using (true);
create policy houses_admin on houses for all to authenticated using (is_admin()) with check (is_admin());

-- Invite codes: admins only. Residents check codes through claim_house().
create policy invites_admin on house_invites for all to authenticated using (is_admin()) with check (is_admin());

-- People: yourself, your household, admins. Age/gender/relatives never leave this circle.
create policy people_read on people for select to authenticated
  using (user_id = auth.uid() or house_no in (select my_house_nos()) or is_admin());
create policy people_update_self on people for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy people_admin on people for all to authenticated using (is_admin()) with check (is_admin());

create policy hm_read on household_memberships for select to authenticated
  using (house_no in (select my_house_nos()) or is_admin());
create policy hm_admin on household_memberships for all to authenticated using (is_admin()) with check (is_admin());

create policy rwa_read on rwa_memberships for select to authenticated
  using (house_no in (select my_house_nos()) or is_admin());
create policy rwa_admin on rwa_memberships for all to authenticated using (is_admin()) with check (is_admin());

-- Committee: everyone can see who is on it; admins propose, a second admin approves via RPC.
create policy committee_read on committee_roles for select to authenticated using (true);
create policy committee_propose on committee_roles for insert to authenticated
  with check (is_admin() and proposed_by = auth.uid() and approved_by is null);

-- Claims: your own, those for your houses (primary contact approves), admins.
create policy claims_read on house_claims for select to authenticated
  using (user_id = auth.uid() or house_no in (select my_house_nos()) or is_admin());

-- Fees: amounts are admin and auditor only. Residents use my_fee_status().
create policy rates_read on fee_rates for select to authenticated using (is_admin() or is_auditor());
create policy rates_admin on fee_rates for all to authenticated using (is_admin()) with check (is_admin());
create policy charges_read on fee_charges for select to authenticated using (is_admin() or is_auditor());
create policy charges_admin on fee_charges for all to authenticated using (is_admin()) with check (is_admin());
create policy payments_read on payments for select to authenticated using (is_admin() or is_auditor());
create policy payments_admin on payments for all to authenticated using (is_admin()) with check (is_admin());

create policy notices_read on notices for select to authenticated using (true);
create policy notices_admin on notices for all to authenticated using (is_admin()) with check (is_admin());

create policy audit_read on audit_log for select to authenticated using (is_admin() or is_auditor());

-- ---------------------------------------------------------------- reference data
insert into fee_rates (fee_type, year, amount)
select t, y, case when y >= 2026 then 1000 else 500 end
from unnest(array['membership', 'subscription']::fee_type[]) t, generate_series(2017, 2030) y;

-- Residents may edit only their own contact and privacy fields, never house, source or confirmation.
revoke update on people from authenticated;
grant update (full_name, age, gender, relative_type, relative_name, phone, show_phone, hidden_from_directory)
  on people to authenticated;
