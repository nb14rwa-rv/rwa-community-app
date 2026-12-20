-- Stored fund documents: the fund-documents Edge Function uploads the file to the association's private Drive
-- folder, then calls these two functions AS THE SIGNED-IN ADMIN (so auth.uid() and the audit log are right).
-- No service-role key is involved. Pasted links keep using add_fund_link / remove_fund_link.

create or replace function add_fund_file(
  p_title text, p_doc_type text, p_drive_file_id text, p_file_name text, p_mime_type text, p_size_bytes int,
  p_event_id uuid default null, p_expense_batch_id uuid default null, p_donation_batch_id uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_title text := nullif(btrim(p_title), '');
  v_file text := nullif(btrim(p_drive_file_id), '');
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
  if v_file is null or v_file !~ '^[A-Za-z0-9_-]{10,}$' then raise exception 'invalid stored file'; end if;
  if p_size_bytes is null or p_size_bytes <= 0 or p_size_bytes > 10485760 then raise exception 'a file can be 10 MB at most'; end if;
  if p_mime_type is null or p_mime_type not in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp') then
    raise exception 'upload a PDF, JPG, PNG or WebP file';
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
  if exists (select 1 from fund_documents where drive_file_id = v_file) then raise exception 'this file is already attached'; end if;

  insert into fund_documents (doc_type, title, drive_file_id, file_name, mime_type, size_bytes,
                              event_id, expense_id, donation_batch_id, uploaded_by)
  values (p_doc_type, v_title, v_file, left(p_file_name, 200), p_mime_type, p_size_bytes,
          v_event, v_exp.id, p_donation_batch_id, auth.uid())
  returning id into v_id;

  perform log_action('fund_document_added', 'fund_documents', v_id::text,
                     jsonb_build_object('title', v_title, 'doc_type', p_doc_type, 'event_id', v_event,
                                        'expense_id', v_exp.id, 'donation_batch_id', p_donation_batch_id,
                                        'stored', true, 'size_bytes', p_size_bytes));
  return v_id;
end $$;

-- Removes a stored-file entry and returns the Drive file id so the Edge Function can trash the file.
create or replace function remove_fund_file(p_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare v_d fund_documents;
begin
  if not is_admin() then raise exception 'not allowed: admins only'; end if;
  select * into v_d from fund_documents where id = p_id;
  if not found then raise exception 'document not found'; end if;
  if v_d.drive_file_id is null then raise exception 'a pasted link is removed with remove_fund_link'; end if;
  if exists (select 1 from events e where e.id = v_d.event_id and e.funds_closed_on is not null) then
    raise exception 'the funds of this event are closed: reopen them first';
  end if;
  delete from fund_documents where id = p_id;
  perform log_action('fund_document_removed', 'fund_documents', p_id::text,
                     jsonb_build_object('title', v_d.title, 'stored', true));
  return v_d.drive_file_id;
end $$;

revoke execute on function add_fund_file(text, text, text, text, text, int, uuid, uuid, uuid) from public, anon;
grant execute on function add_fund_file(text, text, text, text, text, int, uuid, uuid, uuid) to authenticated;
revoke execute on function remove_fund_file(uuid) from public, anon;
grant execute on function remove_fund_file(uuid) to authenticated;
