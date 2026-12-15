-- Log of reminders an admin has sent (opened in WhatsApp). Append-only; written only by log_reminder().
-- It records that an admin tapped Send, not that WhatsApp delivered it.

create table reminder_log (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('door', 'group')),
  house_no text references houses on delete cascade,
  sent_by uuid references auth.users,
  sent_at timestamptz not null default now(),
  check ((kind = 'door') = (house_no is not null))
);
create index reminder_log_house_idx on reminder_log (house_no, sent_at desc);

alter table reminder_log enable row level security;
create policy reminder_log_read on reminder_log for select to authenticated using (is_admin());
grant select on reminder_log to authenticated;

create function log_reminder(p_kind text, p_house_no text default null)
returns timestamptz language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_at timestamptz;
begin
  if not is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  insert into reminder_log (kind, house_no, sent_by) values (p_kind, p_house_no, auth.uid())
    returning id, sent_at into v_id, v_at;
  perform log_action('reminder_sent', 'reminder_log', v_id::text, jsonb_build_object('kind', p_kind, 'house_no', p_house_no));
  return v_at;
end $$;

-- Latest reminder per door, and for the group (house_no null). Admin only.
create function reminders_last()
returns table (kind text, house_no text, last_sent_at timestamptz, times int)
language sql stable security definer set search_path = public as $$
  select r.kind, r.house_no, max(r.sent_at), count(*)::int
  from reminder_log r
  where is_admin()
  group by r.kind, r.house_no;
$$;

revoke execute on function log_reminder(text, text) from public, anon;
revoke execute on function reminders_last() from public, anon;
grant execute on function log_reminder(text, text) to authenticated;
grant execute on function reminders_last() to authenticated;
