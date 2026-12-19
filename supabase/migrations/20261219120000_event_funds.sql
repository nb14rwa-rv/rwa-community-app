-- Event funds: donations tagged to an event, expenses, volunteer reimbursements, cash deposits and document
-- references. Spec: docs/superpowers/specs/2026-12-19-event-funds-design.md
-- Everything new is append-only and written only through admin functions. Fees, payments and badges are untouched.
-- record_donation / reverse_donation / household_donations are re-created (new optional event argument,
-- closed-event guard, event title in the household list).

-- ---------------------------------------------------------------- events and donations
alter table events
  add column funds_closed_on date,
  add column funds_closed_by uuid references auth.users,
  add column funds_carried int,                     -- balance moved to general funds on closing (negative = shortfall)
  add constraint events_funds_closed_together
    check ((funds_closed_on is null) = (funds_carried is null));

alter table donations add column event_id uuid references events;   -- null = general funds
create index donations_event on donations (event_id);

-- ---------------------------------------------------------------- expenses
create table expenses (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null,
  event_id uuid references events,                           -- null = general funds
  amount int not null,                                       -- whole rupees; negative on a reversal
  spent_on date not null,
  category text not null check (category in
    ('stage', 'food', 'sound_light', 'printing', 'decor', 'performers', 'transport', 'supplies', 'other')),
  payee text check (char_length(payee) <= 120),
  description text not null check (char_length(btrim(description)) >= 10 and char_length(description) <= 300),
  bill_no text check (char_length(bill_no) <= 60),
  petty_cash boolean not null default false,
  paid_by_kind text not null check (paid_by_kind in ('association', 'volunteer')),
  method payment_method not null,
  paid_by_name text not null check (btrim(paid_by_name) <> ''),   -- the Treasurer, or the volunteer who paid
  reference text,
  note text,                                                 -- the reason, on a reversal row
  recorded_by uuid references auth.users,
  reverses_expense_id uuid unique references expenses,
  created_at timestamptz not null default now(),
  check ((reverses_expense_id is null and amount > 0) or (reverses_expense_id is not null and amount < 0))
);
create index expenses_batch on expenses (batch_id);
create index expenses_event on expenses (event_id);

create table expense_reimbursements (
  id uuid primary key default gen_random_uuid(),
  expense_id uuid not null references expenses,
  amount int not null,                                       -- the expense amount; negative on a reversal
  paid_on date not null,
  method payment_method not null,
  reference text,
  paid_by_name text not null check (btrim(paid_by_name) <> ''),   -- who handed the money back
  note text,
  recorded_by uuid references auth.users,
  reverses_id uuid unique references expense_reimbursements,
  created_at timestamptz not null default now(),
  check ((reverses_id is null and amount > 0) or (reverses_id is not null and amount < 0))
);
create index expense_reimbursements_expense on expense_reimbursements (expense_id);

create table cash_deposits (
  id uuid primary key default gen_random_uuid(),
  event_id uuid references events,
  amount int not null,
  deposited_on date not null,
  reference text not null check (btrim(reference) <> ''),    -- deposit slip or bank reference
  note text,
  recorded_by uuid references auth.users,
  reverses_id uuid unique references cash_deposits,
  created_at timestamptz not null default now(),
  check ((reverses_id is null and amount > 0) or (reverses_id is not null and amount < 0))
);
create index cash_deposits_event on cash_deposits (event_id);

-- Bills, vouchers, quotations and so on. The file itself lives in the association's private Google Drive folder
-- (written by the fund-documents Edge Function with the service role) or is only a pasted Drive link.
create table fund_documents (
  id uuid primary key default gen_random_uuid(),
  doc_type text not null check (doc_type in ('bill', 'voucher', 'quotation', 'estimate', 'purchase_order', 'other')),
  title text not null check (btrim(title) <> '' and char_length(title) <= 120),
  drive_file_id text,
  link_url text,
  file_name text,
  mime_type text,
  size_bytes int,
  event_id uuid references events,
  expense_id uuid references expenses,
  donation_batch_id uuid,
  uploaded_by uuid references auth.users,
  created_at timestamptz not null default now(),
  check (drive_file_id is not null or link_url is not null)
);
create index fund_documents_event on fund_documents (event_id);
create index fund_documents_expense on fund_documents (expense_id);

alter table expenses enable row level security;
alter table expense_reimbursements enable row level security;
alter table cash_deposits enable row level security;
alter table fund_documents enable row level security;
create policy expenses_read on expenses for select to authenticated using (is_admin());
create policy expense_reimbursements_read on expense_reimbursements for select to authenticated using (is_admin());
create policy cash_deposits_read on cash_deposits for select to authenticated using (is_admin());
create policy fund_documents_read on fund_documents for select to authenticated using (is_admin());
grant select on expenses, expense_reimbursements, cash_deposits, fund_documents to authenticated;

-- ---------------------------------------------------------------- internal helpers (not callable by anyone signed in)
create or replace function fund_collected(p_event uuid) returns int
language sql stable security definer set search_path = public as $$
  select coalesce(sum(amount), 0)::int from donations where event_id is not distinct from p_event;
$$;

create or replace function fund_spent(p_event uuid) returns int
language sql stable security definer set search_path = public as $$
  select coalesce(sum(amount), 0)::int from expenses where event_id is not distinct from p_event;
$$;

-- Cash the Treasurer should be holding for this event or general funds, before any carry on closing.
create or replace function fund_cash_raw(p_event uuid) returns int
language sql stable security definer set search_path = public as $$
  select (
    (select coalesce(sum(amount), 0) from donations where event_id is not distinct from p_event and method = 'cash')
  - (select coalesce(sum(amount), 0) from expenses
      where event_id is not distinct from p_event and paid_by_kind = 'association' and method = 'cash')
  - (select coalesce(sum(r.amount), 0) from expense_reimbursements r join expenses e on e.id = r.expense_id
      where e.event_id is not distinct from p_event and r.method = 'cash')
  - (select coalesce(sum(amount), 0) from cash_deposits where event_id is not distinct from p_event)
  )::int;
$$;

-- Volunteer-paid expenses of an event that have no live reimbursement and are not reversed.
create or replace function fund_open_reimbursements(p_event uuid) returns table (n int, total int)
language sql stable security definer set search_path = public as $$
  select count(*)::int, coalesce(sum(e.amount), 0)::int
    from expenses e
   where e.event_id is not distinct from p_event and e.reverses_expense_id is null and e.paid_by_kind = 'volunteer'
     and not exists (select 1 from expenses r where r.reverses_expense_id = e.id)
     and not exists (select 1 from expense_reimbursements x
                      where x.expense_id = e.id and x.reverses_id is null
                        and not exists (select 1 from expense_reimbursements y where y.reverses_id = x.id));
$$;

revoke execute on function fund_collected(uuid), fund_spent(uuid), fund_cash_raw(uuid), fund_open_reimbursements(uuid)
  from public, anon, authenticated;

-- ---------------------------------------------------------------- record_donation (re-created, optional event)
drop function record_donation(uuid, text, int, payment_method, date, text, text, text, text);
create function record_donation(
  p_person_id uuid, p_donor_name text, p_amount int, p_method payment_method, p_paid_on date,
  p_reference text default null, p_receipt_no text default null, p_received_by text default null,
  p_purpose text default null, p_event_id uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_name text := nullif(btrim(p_donor_name), '');
  v_ref text := nullif(btrim(p_reference), '');
  v_rcpt text := nullif(btrim(p_receipt_no), '');
  v_by text := nullif(btrim(p_received_by), '');
  v_purpose text := nullif(btrim(p_purpose), '');
  v_batch uuid := gen_random_uuid();
  v_person people;
  v_event events;
begin
  if not is_admin() then raise exception 'not allowed: admins only'; end if;
  if p_person_id is not null and v_name is not null then raise exception 'give either a resident or a donor name, not both'; end if;
  if p_person_id is null and v_name is null then raise exception 'a donor name is required'; end if;
  if p_method not in ('upi', 'bank_transfer', 'cash') then raise exception 'choose UPI, bank transfer or cash'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'amount must be more than zero'; end if;
  if p_paid_on is null or p_paid_on > current_date then raise exception 'payment date cannot be in the future'; end if;
  if p_method in ('upi', 'bank_transfer') and v_ref is null then raise exception 'bank reference is required'; end if;
  if p_method = 'cash' and (v_rcpt is null or v_by is null) then
    raise exception 'receipt number and received-by name are required for cash';
  end if;
  if char_length(v_purpose) > 120 then raise exception 'purpose is too long (120 characters at most)'; end if;

  if p_event_id is not null then
    select * into v_event from events where id = p_event_id;
    if not found then raise exception 'event not found'; end if;
    if v_event.funds_closed_on is not null then raise exception 'the funds of this event are closed'; end if;
  end if;

  if p_person_id is not null then
    select * into v_person from people where id = p_person_id;
    if not found then raise exception 'person not found'; end if;
    v_name := v_person.full_name;
  end if;

  -- The same bank reference (or cash receipt number) cannot be recorded twice, as a payment or a donation, unless reversed.
  perform pg_advisory_xact_lock(hashtext(p_method::text || '|' || coalesce(v_ref, v_rcpt)));
  if exists (
    select 1 from payments o
     where o.reverses_payment_id is null and o.amount > 0 and o.method = p_method
       and (case when p_method = 'cash' then o.receipt_no = v_rcpt else o.reference = v_ref end)
       and not exists (select 1 from payments r where r.reverses_payment_id = o.id)
  ) or exists (
    select 1 from donations d
     where d.reverses_donation_id is null and d.amount > 0 and d.method = p_method
       and (case when p_method = 'cash' then d.receipt_no = v_rcpt else d.reference = v_ref end)
       and not exists (select 1 from donations r where r.reverses_donation_id = d.id)
  ) then raise exception 'this reference or receipt number is already recorded'; end if;

  insert into donations (batch_id, person_id, house_no, donor_name, amount, method, reference, receipt_no,
                         received_by_name, paid_on, purpose, recorded_by, event_id)
  values (v_batch, p_person_id, v_person.house_no, v_name, p_amount, p_method, v_ref, v_rcpt, v_by,
          p_paid_on, v_purpose, auth.uid(), p_event_id);

  perform log_action('donation_recorded', 'donations', v_batch::text,
                     jsonb_build_object('person_id', p_person_id, 'donor_name', v_name, 'amount', p_amount,
                                        'method', p_method, 'reference', v_ref, 'receipt_no', v_rcpt,
                                        'received_by', v_by, 'paid_on', p_paid_on, 'purpose', v_purpose,
                                        'event_id', p_event_id));
  return v_batch;
end $$;

-- ---------------------------------------------------------------- reverse_donation (re-created: copies the event, closed-event guard)
create or replace function reverse_donation(p_batch_id uuid, p_reason text)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_reason text := nullif(btrim(p_reason), '');
  v_new uuid := gen_random_uuid();
  v_n int;
begin
  if not is_admin() then raise exception 'not allowed: admins only'; end if;
  if v_reason is null then raise exception 'a reason is required'; end if;
  if exists (select 1 from donations d join events e on e.id = d.event_id
              where d.batch_id = p_batch_id and e.funds_closed_on is not null) then
    raise exception 'the funds of this event are closed: reopen them first';
  end if;

  insert into donations (batch_id, person_id, house_no, donor_name, amount, method, reference, receipt_no,
                         received_by_name, paid_on, purpose, note, recorded_by, reverses_donation_id, event_id)
  select v_new, o.person_id, o.house_no, o.donor_name, -o.amount, o.method, o.reference, o.receipt_no,
         o.received_by_name, o.paid_on, o.purpose, v_reason, auth.uid(), o.id, o.event_id
    from donations o
   where o.batch_id = p_batch_id and o.reverses_donation_id is null and o.amount > 0
     and not exists (select 1 from donations r where r.reverses_donation_id = o.id);
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'nothing to reverse for this donation'; end if;

  perform log_action('donation_reversed', 'donations', p_batch_id::text,
                     jsonb_build_object('reason', v_reason, 'rows', v_n, 'reversal_batch', v_new));
  return v_n;
end $$;

-- ---------------------------------------------------------------- household_donations (re-created: event title)
drop function household_donations(text);
create function household_donations(p_house_no text)
returns table (batch_id uuid, donor_name text, amount int, method text, paid_on date, purpose text, reversed boolean,
               event_title text)
language sql stable security definer set search_path = public as $$
  select d.batch_id, d.donor_name, d.amount, d.method::text, d.paid_on, d.purpose,
         exists (select 1 from donations r where r.reverses_donation_id = d.id),
         ev.title
    from donations d
    left join events ev on ev.id = d.event_id
   where can_view_house_fees(p_house_no) and d.house_no = p_house_no
     and d.reverses_donation_id is null
   order by d.paid_on desc, d.created_at desc;
$$;

-- ---------------------------------------------------------------- record_expense
create or replace function record_expense(
  p_event_id uuid, p_amount int, p_spent_on date, p_category text, p_description text,
  p_paid_by_kind text, p_method payment_method, p_paid_by_name text,
  p_payee text default null, p_reference text default null, p_bill_no text default null,
  p_petty_cash boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_desc text := nullif(btrim(p_description), '');
  v_payee text := nullif(btrim(p_payee), '');
  v_by text := nullif(btrim(p_paid_by_name), '');
  v_ref text := nullif(btrim(p_reference), '');
  v_bill text := nullif(btrim(p_bill_no), '');
  v_batch uuid := gen_random_uuid();
  v_event events;
begin
  if not is_admin() then raise exception 'not allowed: admins only'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'amount must be more than zero'; end if;
  if p_spent_on is null or p_spent_on > current_date then raise exception 'spend date cannot be in the future'; end if;
  if p_category is null or p_category not in
     ('stage', 'food', 'sound_light', 'printing', 'decor', 'performers', 'transport', 'supplies', 'other') then
    raise exception 'choose a category';
  end if;
  if v_desc is null or char_length(v_desc) < 10 then
    raise exception 'say what it was for (description of at least 10 characters)';
  end if;
  if char_length(v_desc) > 300 then raise exception 'description is too long (300 characters at most)'; end if;
  if char_length(v_payee) > 120 then raise exception 'payee is too long (120 characters at most)'; end if;
  if char_length(v_bill) > 60 then raise exception 'bill number is too long (60 characters at most)'; end if;
  if p_paid_by_kind is null or p_paid_by_kind not in ('association', 'volunteer') then
    raise exception 'say who paid: the association or a volunteer';
  end if;
  if p_method not in ('upi', 'bank_transfer', 'cash') then raise exception 'choose UPI, bank transfer or cash'; end if;
  if v_by is null then raise exception 'the name of the person who paid is required'; end if;
  if p_paid_by_kind = 'association' and p_method in ('upi', 'bank_transfer') and v_ref is null then
    raise exception 'bank reference is required';
  end if;

  if p_event_id is not null then
    select * into v_event from events where id = p_event_id;
    if not found then raise exception 'event not found'; end if;
    if v_event.funds_closed_on is not null then raise exception 'the funds of this event are closed'; end if;
  end if;

  insert into expenses (batch_id, event_id, amount, spent_on, category, payee, description, bill_no, petty_cash,
                        paid_by_kind, method, paid_by_name, reference, recorded_by)
  values (v_batch, p_event_id, p_amount, p_spent_on, p_category, v_payee, v_desc, v_bill, coalesce(p_petty_cash, false),
          p_paid_by_kind, p_method, v_by, v_ref, auth.uid());

  perform log_action('expense_recorded', 'expenses', v_batch::text,
                     jsonb_build_object('event_id', p_event_id, 'amount', p_amount, 'spent_on', p_spent_on,
                                        'category', p_category, 'payee', v_payee, 'paid_by_kind', p_paid_by_kind,
                                        'method', p_method, 'paid_by', v_by, 'reference', v_ref, 'bill_no', v_bill,
                                        'petty_cash', coalesce(p_petty_cash, false)));
  return v_batch;
end $$;

-- ---------------------------------------------------------------- reverse_expense
-- A reversal also reverses the expense's live reimbursement, so the cash figure stays right.
create or replace function reverse_expense(p_batch_id uuid, p_reason text)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_reason text := nullif(btrim(p_reason), '');
  v_new uuid := gen_random_uuid();
  v_n int;
begin
  if not is_admin() then raise exception 'not allowed: admins only'; end if;
  if v_reason is null then raise exception 'a reason is required'; end if;
  if exists (select 1 from expenses x join events e on e.id = x.event_id
              where x.batch_id = p_batch_id and e.funds_closed_on is not null) then
    raise exception 'the funds of this event are closed: reopen them first';
  end if;

  insert into expenses (batch_id, event_id, amount, spent_on, category, payee, description, bill_no, petty_cash,
                        paid_by_kind, method, paid_by_name, reference, note, recorded_by, reverses_expense_id)
  select v_new, o.event_id, -o.amount, o.spent_on, o.category, o.payee, o.description, o.bill_no, o.petty_cash,
         o.paid_by_kind, o.method, o.paid_by_name, o.reference, v_reason, auth.uid(), o.id
    from expenses o
   where o.batch_id = p_batch_id and o.reverses_expense_id is null and o.amount > 0
     and not exists (select 1 from expenses r where r.reverses_expense_id = o.id);
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'nothing to reverse for this expense'; end if;

  insert into expense_reimbursements (expense_id, amount, paid_on, method, reference, paid_by_name, note, recorded_by, reverses_id)
  select x.expense_id, -x.amount, x.paid_on, x.method, x.reference, x.paid_by_name,
         'expense reversed: ' || v_reason, auth.uid(), x.id
    from expense_reimbursements x
    join expenses o on o.id = x.expense_id
   where o.batch_id = p_batch_id and x.reverses_id is null
     and not exists (select 1 from expense_reimbursements y where y.reverses_id = x.id);

  perform log_action('expense_reversed', 'expenses', p_batch_id::text,
                     jsonb_build_object('reason', v_reason, 'rows', v_n, 'reversal_batch', v_new));
  return v_n;
end $$;

-- ---------------------------------------------------------------- record_reimbursement / reverse_reimbursement
create or replace function record_reimbursement(
  p_expense_id uuid, p_paid_on date, p_method payment_method, p_paid_by_name text, p_reference text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_by text := nullif(btrim(p_paid_by_name), '');
  v_ref text := nullif(btrim(p_reference), '');
  v_exp expenses;
  v_id uuid;
begin
  if not is_admin() then raise exception 'not allowed: admins only'; end if;
  select * into v_exp from expenses where id = p_expense_id and reverses_expense_id is null;
  if not found then raise exception 'expense not found'; end if;
  perform pg_advisory_xact_lock(hashtext('reimburse|' || p_expense_id::text));
  if v_exp.paid_by_kind <> 'volunteer' then raise exception 'only an expense paid by a volunteer is reimbursed'; end if;
  if exists (select 1 from expenses r where r.reverses_expense_id = v_exp.id) then
    raise exception 'this expense was reversed';
  end if;
  if exists (select 1 from expense_reimbursements x
              where x.expense_id = v_exp.id and x.reverses_id is null
                and not exists (select 1 from expense_reimbursements y where y.reverses_id = x.id)) then
    raise exception 'this expense is already reimbursed';
  end if;
  if p_method not in ('upi', 'bank_transfer', 'cash') then raise exception 'choose UPI, bank transfer or cash'; end if;
  if p_paid_on is null or p_paid_on > current_date then raise exception 'payment date cannot be in the future'; end if;
  if p_paid_on < v_exp.spent_on then raise exception 'reimbursement cannot be before the spend'; end if;
  if v_by is null then raise exception 'the name of the person who paid back is required'; end if;
  if p_method in ('upi', 'bank_transfer') and v_ref is null then raise exception 'bank reference is required'; end if;

  insert into expense_reimbursements (expense_id, amount, paid_on, method, reference, paid_by_name, recorded_by)
  values (v_exp.id, v_exp.amount, p_paid_on, p_method, v_ref, v_by, auth.uid())
  returning id into v_id;

  perform log_action('reimbursement_recorded', 'expense_reimbursements', v_id::text,
                     jsonb_build_object('expense_batch', v_exp.batch_id, 'amount', v_exp.amount, 'paid_on', p_paid_on,
                                        'method', p_method, 'reference', v_ref, 'paid_by', v_by));
  return v_id;
end $$;

create or replace function reverse_reimbursement(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_reason text := nullif(btrim(p_reason), '');
  v_x expense_reimbursements;
begin
  if not is_admin() then raise exception 'not allowed: admins only'; end if;
  if v_reason is null then raise exception 'a reason is required'; end if;
  select * into v_x from expense_reimbursements where id = p_id and reverses_id is null;
  if not found then raise exception 'reimbursement not found'; end if;
  if exists (select 1 from expense_reimbursements y where y.reverses_id = v_x.id) then
    raise exception 'nothing to reverse for this reimbursement';
  end if;
  if exists (select 1 from expenses x join events e on e.id = x.event_id
              where x.id = v_x.expense_id and e.funds_closed_on is not null) then
    raise exception 'the funds of this event are closed: reopen them first';
  end if;

  insert into expense_reimbursements (expense_id, amount, paid_on, method, reference, paid_by_name, note, recorded_by, reverses_id)
  values (v_x.expense_id, -v_x.amount, v_x.paid_on, v_x.method, v_x.reference, v_x.paid_by_name, v_reason, auth.uid(), v_x.id);

  perform log_action('reimbursement_reversed', 'expense_reimbursements', p_id::text, jsonb_build_object('reason', v_reason));
end $$;

-- ---------------------------------------------------------------- cash deposits
create or replace function record_cash_deposit(p_event_id uuid, p_amount int, p_deposited_on date, p_reference text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_ref text := nullif(btrim(p_reference), '');
  v_event events;
  v_id uuid;
begin
  if not is_admin() then raise exception 'not allowed: admins only'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'amount must be more than zero'; end if;
  if p_deposited_on is null or p_deposited_on > current_date then raise exception 'deposit date cannot be in the future'; end if;
  if v_ref is null then raise exception 'deposit slip number or bank reference is required'; end if;
  if p_event_id is not null then
    select * into v_event from events where id = p_event_id;
    if not found then raise exception 'event not found'; end if;
    if v_event.funds_closed_on is not null then raise exception 'the funds of this event are closed'; end if;
  end if;

  insert into cash_deposits (event_id, amount, deposited_on, reference, recorded_by)
  values (p_event_id, p_amount, p_deposited_on, v_ref, auth.uid())
  returning id into v_id;

  perform log_action('cash_deposit_recorded', 'cash_deposits', v_id::text,
                     jsonb_build_object('event_id', p_event_id, 'amount', p_amount, 'deposited_on', p_deposited_on, 'reference', v_ref));
  return v_id;
end $$;

create or replace function reverse_cash_deposit(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_reason text := nullif(btrim(p_reason), '');
  v_d cash_deposits;
begin
  if not is_admin() then raise exception 'not allowed: admins only'; end if;
  if v_reason is null then raise exception 'a reason is required'; end if;
  select * into v_d from cash_deposits where id = p_id and reverses_id is null;
  if not found then raise exception 'deposit not found'; end if;
  if exists (select 1 from cash_deposits y where y.reverses_id = v_d.id) then
    raise exception 'nothing to reverse for this deposit';
  end if;
  if exists (select 1 from events e where e.id = v_d.event_id and e.funds_closed_on is not null) then
    raise exception 'the funds of this event are closed: reopen them first';
  end if;

  insert into cash_deposits (event_id, amount, deposited_on, reference, note, recorded_by, reverses_id)
  values (v_d.event_id, -v_d.amount, v_d.deposited_on, v_d.reference, v_reason, auth.uid(), v_d.id);

  perform log_action('cash_deposit_reversed', 'cash_deposits', p_id::text, jsonb_build_object('reason', v_reason));
end $$;

-- ---------------------------------------------------------------- closing and reopening an event's funds
create or replace function close_event_funds(p_event_id uuid)
returns int language plpgsql security definer set search_path = public as $$
declare
  v_event events;
  v_carried int;
  v_open record;
begin
  if not is_admin() then raise exception 'not allowed: admins only'; end if;
  select * into v_event from events where id = p_event_id for update;
  if not found then raise exception 'event not found'; end if;
  if v_event.funds_closed_on is not null then raise exception 'the funds of this event are already closed'; end if;
  select * into v_open from fund_open_reimbursements(p_event_id);
  if v_open.n > 0 then
    raise exception 'pay back or reverse the % volunteer expense(s) still to be reimbursed first', v_open.n;
  end if;

  v_carried := fund_collected(p_event_id) - fund_spent(p_event_id);
  update events set funds_closed_on = current_date, funds_closed_by = auth.uid(), funds_carried = v_carried
   where id = p_event_id;

  perform log_action('event_funds_closed', 'events', p_event_id::text,
                     jsonb_build_object('carried', v_carried, 'cash_carried', fund_cash_raw(p_event_id)));
  return v_carried;
end $$;

create or replace function reopen_event_funds(p_event_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_event events;
begin
  if not is_admin() then raise exception 'not allowed: admins only'; end if;
  select * into v_event from events where id = p_event_id for update;
  if not found then raise exception 'event not found'; end if;
  if v_event.funds_closed_on is null then raise exception 'the funds of this event are not closed'; end if;
  update events set funds_closed_on = null, funds_closed_by = null, funds_carried = null where id = p_event_id;
  perform log_action('event_funds_reopened', 'events', p_event_id::text, jsonb_build_object('was_carried', v_event.funds_carried));
end $$;

-- ---------------------------------------------------------------- event_funds_summary (residents and admins: totals only)
-- One row per event that has money activity, plus a general-funds row (event_id null). No names, no doors, no entries.
create or replace function event_funds_summary()
returns table (event_id uuid, title text, starts_on date, closed boolean, collected int, spent int, balance int, carried int)
language sql stable security definer set search_path = public as $$
  with rows as (
    select e.id, e.title, e.starts_on, e.funds_closed_on is not null as closed, e.funds_carried,
           fund_collected(e.id) as collected, fund_spent(e.id) as spent
      from events e
     where exists (select 1 from donations d where d.event_id = e.id)
        or exists (select 1 from expenses x where x.event_id = e.id)
  ), general as (
    select fund_collected(null) as collected, fund_spent(null) as spent,
           coalesce((select sum(funds_carried) from events where funds_closed_on is not null), 0)::int as carried
  )
  select r.id, r.title, r.starts_on, r.closed, r.collected, r.spent,
         case when r.closed then 0 else r.collected - r.spent end, r.funds_carried
    from rows r
   where (is_admin() or is_verified_resident())
  union all
  select null::uuid, 'General funds', null::date, false, g.collected, g.spent,
         g.collected - g.spent + g.carried, g.carried
    from general g
   where (is_admin() or is_verified_resident())
     and (g.collected <> 0 or g.spent <> 0 or g.carried <> 0);
$$;

-- ---------------------------------------------------------------- admin ledger views
create or replace function event_fund_totals(p_event_id uuid)
returns table (collected int, spent int, balance int, open_reimbursements int, open_reimbursement_amount int,
               cash_in_hand int, closed boolean, carried int, cash_carried int)
language sql stable security definer set search_path = public as $$
  with ev as (select * from events where id = p_event_id),
       o as (select * from fund_open_reimbursements(p_event_id)),
       gen as (select coalesce(sum(funds_carried), 0)::int as carried,
                      coalesce(sum(fund_cash_raw(id)), 0)::int as cash
                 from events where funds_closed_on is not null)
  select fund_collected(p_event_id), fund_spent(p_event_id),
         case when p_event_id is null then fund_collected(null) - fund_spent(null) + (select carried from gen)
              when (select funds_closed_on from ev) is not null then 0
              else fund_collected(p_event_id) - fund_spent(p_event_id) end,
         (select n from o), (select total from o),
         case when p_event_id is null then fund_cash_raw(null) + (select cash from gen)
              when (select funds_closed_on from ev) is not null then 0
              else fund_cash_raw(p_event_id) end,
         coalesce((select funds_closed_on is not null from ev), false),
         case when p_event_id is null then (select carried from gen) else (select funds_carried from ev) end,
         case when p_event_id is not null and (select funds_closed_on from ev) is not null
              then fund_cash_raw(p_event_id) end
   where is_admin() and (p_event_id is null or exists (select 1 from ev));
$$;

create or replace function event_expense_categories(p_event_id uuid)
returns table (category text, total int)
language sql stable security definer set search_path = public as $$
  select x.category, sum(x.amount)::int
    from expenses x
   where is_admin() and x.event_id is not distinct from p_event_id
   group by x.category
  having sum(x.amount) <> 0
   order by 2 desc;
$$;

-- Every original entry (reversals are shown as a flag on the entry they cancel), newest first.
create or replace function event_ledger(p_event_id uuid)
returns table (kind text, entry_id uuid, entry_date date, who text, detail text, category text, amount int,
               method text, reference text, paid_by_kind text, reimbursement text, bill_no text, petty_cash boolean,
               reversed boolean, doc_count int)
language sql stable security definer set search_path = public as $$
  select * from (
    select 'donation'::text, d.batch_id, d.paid_on, d.donor_name, d.purpose, null::text, d.amount, d.method::text,
           coalesce(d.reference, d.receipt_no), null::text, null::text, null::text, false,
           exists (select 1 from donations r where r.reverses_donation_id = d.id),
           (select count(*)::int from fund_documents f where f.donation_batch_id = d.batch_id)
      from donations d
     where d.event_id is not distinct from p_event_id and d.reverses_donation_id is null
    union all
    select 'expense', x.batch_id, x.spent_on, coalesce(x.payee, x.paid_by_name), x.description, x.category, x.amount,
           x.method::text, x.reference, x.paid_by_kind,
           case when x.paid_by_kind <> 'volunteer' then null
                when exists (select 1 from expense_reimbursements m
                              where m.expense_id = x.id and m.reverses_id is null
                                and not exists (select 1 from expense_reimbursements y where y.reverses_id = m.id))
                  then 'paid' else 'pending' end,
           x.bill_no, x.petty_cash,
           exists (select 1 from expenses r where r.reverses_expense_id = x.id),
           (select count(*)::int from fund_documents f where f.expense_id = x.id)
      from expenses x
     where x.event_id is not distinct from p_event_id and x.reverses_expense_id is null
    union all
    select 'deposit', c.id, c.deposited_on, null, 'Cash deposited', null, c.amount, 'cash', c.reference, null, null, null, false,
           exists (select 1 from cash_deposits r where r.reverses_id = c.id), 0
      from cash_deposits c
     where c.event_id is not distinct from p_event_id and c.reverses_id is null
  ) l (kind, entry_id, entry_date, who, detail, category, amount, method, reference, paid_by_kind, reimbursement,
       bill_no, petty_cash, reversed, doc_count)
  where is_admin()
  order by entry_date desc, kind;
$$;

-- Expense ids are needed to act on an entry (reimburse); the ledger exposes the batch, this maps it.
create or replace function expense_id_for_batch(p_batch_id uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select id from expenses where batch_id = p_batch_id and reverses_expense_id is null and is_admin();
$$;

-- ---------------------------------------------------------------- documents: pasted Drive links (the upload path uses the Edge Function)
create or replace function add_fund_link(
  p_title text, p_doc_type text, p_link_url text,
  p_event_id uuid default null, p_expense_batch_id uuid default null, p_donation_batch_id uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_title text := nullif(btrim(p_title), '');
  v_url text := nullif(btrim(p_link_url), '');
  v_exp expenses;
  v_event uuid := p_event_id;
  v_id uuid;
begin
  if not is_admin() then raise exception 'not allowed: admins only'; end if;
  if v_title is null then raise exception 'a title is required'; end if;
  if char_length(v_title) > 120 then raise exception 'title is too long (120 characters at most)'; end if;
  if p_doc_type is null or p_doc_type not in ('bill', 'voucher', 'quotation', 'estimate', 'purchase_order', 'other') then
    raise exception 'choose a document type';
  end if;
  if v_url is null or v_url !~ '^https://(drive|docs)\.google\.com/' then
    raise exception 'paste a Google Drive or Docs link (https://drive.google.com/...)';
  end if;
  if p_expense_batch_id is not null then
    select * into v_exp from expenses where batch_id = p_expense_batch_id and reverses_expense_id is null;
    if not found then raise exception 'expense not found'; end if;
    v_event := v_exp.event_id;
  end if;
  if v_event is not null and not exists (select 1 from events where id = v_event) then raise exception 'event not found'; end if;
  if p_donation_batch_id is not null and not exists (select 1 from donations where batch_id = p_donation_batch_id) then
    raise exception 'donation not found';
  end if;

  insert into fund_documents (doc_type, title, link_url, event_id, expense_id, donation_batch_id, uploaded_by)
  values (p_doc_type, v_title, v_url, v_event, v_exp.id, p_donation_batch_id, auth.uid())
  returning id into v_id;

  perform log_action('fund_document_added', 'fund_documents', v_id::text,
                     jsonb_build_object('title', v_title, 'doc_type', p_doc_type, 'event_id', v_event,
                                        'expense_id', v_exp.id, 'donation_batch_id', p_donation_batch_id));
  return v_id;
end $$;

-- Removes only a pasted-link entry. A Drive file is removed by the Edge Function, which also trashes the file.
create or replace function remove_fund_link(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_d fund_documents;
begin
  if not is_admin() then raise exception 'not allowed: admins only'; end if;
  select * into v_d from fund_documents where id = p_id;
  if not found then raise exception 'document not found'; end if;
  if v_d.drive_file_id is not null then raise exception 'a stored file is removed from the document list in the app'; end if;
  delete from fund_documents where id = p_id;
  perform log_action('fund_document_removed', 'fund_documents', p_id::text, jsonb_build_object('title', v_d.title));
end $$;

-- fund_documents has no delete grant; the function above is the only way a link row goes.

-- ---------------------------------------------------------------- grants
revoke execute on function record_donation(uuid, text, int, payment_method, date, text, text, text, text, uuid) from public, anon;
grant execute on function record_donation(uuid, text, int, payment_method, date, text, text, text, text, uuid) to authenticated;
revoke execute on function household_donations(text) from public, anon;
grant execute on function household_donations(text) to authenticated;
revoke execute on function
  record_expense(uuid, int, date, text, text, text, payment_method, text, text, text, text, boolean),
  reverse_expense(uuid, text),
  record_reimbursement(uuid, date, payment_method, text, text),
  reverse_reimbursement(uuid, text),
  record_cash_deposit(uuid, int, date, text),
  reverse_cash_deposit(uuid, text),
  close_event_funds(uuid), reopen_event_funds(uuid),
  event_funds_summary(), event_fund_totals(uuid), event_expense_categories(uuid), event_ledger(uuid),
  expense_id_for_batch(uuid),
  add_fund_link(text, text, text, uuid, uuid, uuid), remove_fund_link(uuid)
  from public, anon;
grant execute on function
  record_expense(uuid, int, date, text, text, text, payment_method, text, text, text, text, boolean),
  reverse_expense(uuid, text),
  record_reimbursement(uuid, date, payment_method, text, text),
  reverse_reimbursement(uuid, text),
  record_cash_deposit(uuid, int, date, text),
  reverse_cash_deposit(uuid, text),
  close_event_funds(uuid), reopen_event_funds(uuid),
  event_funds_summary(), event_fund_totals(uuid), event_expense_categories(uuid), event_ledger(uuid),
  expense_id_for_batch(uuid),
  add_fund_link(text, text, text, uuid, uuid, uuid), remove_fund_link(uuid)
  to authenticated;
