-- Door numbers only, for the "ask for an invite" form's suggestions and spelling check.
-- Deliberately returns a single text column: no names, no status, no counts. Every gate shows its number anyway.
-- Public (anon) by design; signed-in but unlinked people use the same page, so authenticated gets it too.

create or replace function public_door_numbers()
returns setof text
language sql stable security definer set search_path = public as $$
  select h.house_no from houses h order by h.house_no;
$$;

revoke execute on function public_door_numbers() from public, anon, authenticated;
grant execute on function public_door_numbers() to anon, authenticated;
