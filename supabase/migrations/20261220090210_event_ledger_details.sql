-- The admin Funds tab shows every detail of an entry: the donor's door, who received the cash, who paid,
-- the payee, any note and, on a reversed entry, the reason. Extra columns on event_ledger (admin-only as before).
drop function event_ledger(uuid);

create function event_ledger(p_event_id uuid)
returns table (kind text, entry_id uuid, entry_date date, who text, detail text, category text, amount int,
               method text, reference text, paid_by_kind text, reimbursement text, bill_no text, petty_cash boolean,
               reversed boolean, doc_count int, expense_id uuid, reimbursement_id uuid,
               door text, received_by text, payee text, paid_by_name text, note text, reversal_reason text)
language sql stable security definer set search_path = public as $$
  select * from (
    select 'donation'::text, d.batch_id, d.paid_on, d.donor_name, d.purpose, null::text, d.amount, d.method::text,
           coalesce(d.reference, d.receipt_no), null::text, null::text, null::text, false,
           exists (select 1 from donations r where r.reverses_donation_id = d.id),
           (select count(*)::int from fund_documents f where f.donation_batch_id = d.batch_id),
           null::uuid, null::uuid,
           d.house_no, d.received_by_name, null::text, null::text, d.note,
           (select r.note from donations r where r.reverses_donation_id = d.id limit 1)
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
           (select count(*)::int from fund_documents f where f.expense_id = x.id),
           x.id,
           (select m.id from expense_reimbursements m
             where m.expense_id = x.id and m.reverses_id is null
               and not exists (select 1 from expense_reimbursements y where y.reverses_id = m.id)),
           null::text, null::text, x.payee, x.paid_by_name, x.note,
           (select r.note from expenses r where r.reverses_expense_id = x.id limit 1)
      from expenses x
     where x.event_id is not distinct from p_event_id and x.reverses_expense_id is null
    union all
    select 'deposit', c.id, c.deposited_on, null, 'Cash deposited', null, c.amount, 'cash', c.reference, null, null, null, false,
           exists (select 1 from cash_deposits r where r.reverses_id = c.id), 0, null::uuid, null::uuid,
           null::text, null::text, null::text, null::text, c.note,
           (select r.note from cash_deposits r where r.reverses_id = c.id limit 1)
      from cash_deposits c
     where c.event_id is not distinct from p_event_id and c.reverses_id is null
  ) l (kind, entry_id, entry_date, who, detail, category, amount, method, reference, paid_by_kind, reimbursement,
       bill_no, petty_cash, reversed, doc_count, expense_id, reimbursement_id,
       door, received_by, payee, paid_by_name, note, reversal_reason)
  where is_admin()
  order by entry_date desc, kind;
$$;

revoke execute on function event_ledger(uuid) from public, anon;
grant execute on function event_ledger(uuid) to authenticated;
