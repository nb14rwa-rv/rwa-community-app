-- Instagram posts in the RWA feed. The instagram-sync Edge Function writes (as service_role, through the functions
-- below); residents and admins read; an admin can hide a post. Only text and links are stored, never media.
create table instagram_posts (
  id text primary key,
  media_type text not null check (media_type in ('IMAGE', 'VIDEO', 'CAROUSEL_ALBUM')),
  caption text,
  permalink text not null,
  items jsonb not null default '[]',
  posted_at timestamptz not null,
  hidden boolean not null default false
);
create table instagram_account (
  id int primary key check (id = 1),
  username text,
  name text,
  avatar_url text
);
alter table instagram_posts enable row level security;
alter table instagram_account enable row level security;
grant select on instagram_posts, instagram_account to authenticated;
create policy instagram_posts_read on instagram_posts for select to authenticated using (is_admin() or (not hidden and is_verified_resident()));
create policy instagram_account_read on instagram_account for select to authenticated using (is_admin() or is_verified_resident());

create schema if not exists private;
create table private.instagram_sync (
  id int primary key check (id = 1),
  last_attempt_at timestamptz,
  last_ok_at timestamptz,
  last_error text
);
insert into private.instagram_sync (id) values (1);

-- True at most once per 15 minutes, however many people open the feed at the same moment.
create function instagram_claim_sync() returns boolean
language plpgsql security definer set search_path = public as $$
begin
  update private.instagram_sync set last_attempt_at = now()
  where id = 1 and (last_attempt_at is null or last_attempt_at < now() - interval '15 minutes');
  return found;
end $$;

-- p_posts is the latest posts as Instagram returned them. A post missing from a non-empty list was deleted there
-- (or is older than the list) and is removed; hidden rows are kept so they cannot come back unhidden.
create function instagram_save(p_account jsonb, p_posts jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into instagram_account (id, username, name, avatar_url)
  values (1, p_account->>'username', p_account->>'name', p_account->>'avatar_url')
  on conflict (id) do update set username = excluded.username, name = excluded.name, avatar_url = excluded.avatar_url;

  if jsonb_array_length(p_posts) > 0 then
    delete from instagram_posts where not hidden and id not in (select x->>'id' from jsonb_array_elements(p_posts) x);
    insert into instagram_posts (id, media_type, caption, permalink, items, posted_at)
    select x->>'id', x->>'media_type', x->>'caption', x->>'permalink', coalesce(x->'items', '[]'), (x->>'posted_at')::timestamptz
    from jsonb_array_elements(p_posts) x
    on conflict (id) do update set media_type = excluded.media_type, caption = excluded.caption,
      permalink = excluded.permalink, items = excluded.items, posted_at = excluded.posted_at;
  end if;

  update private.instagram_sync set last_ok_at = now(), last_error = null where id = 1;
end $$;

create function instagram_fail(p_error text) returns void
language sql security definer set search_path = public as $$
  update private.instagram_sync set last_error = left(p_error, 500) where id = 1;
$$;

create function instagram_status() returns table (disconnected boolean, last_ok_at timestamptz)
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Only admins can see this.' using errcode = '42501'; end if;
  return query select s.last_error is not null, s.last_ok_at from private.instagram_sync s where s.id = 1;
end $$;

create function set_instagram_hidden(p_id text, p_hidden boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Only admins can hide posts.' using errcode = '42501'; end if;
  update instagram_posts set hidden = p_hidden where id = p_id;
  if found then perform log_action(case when p_hidden then 'instagram_hide' else 'instagram_unhide' end, 'instagram_posts', p_id); end if;
end $$;

revoke execute on function instagram_claim_sync(), instagram_save(jsonb, jsonb), instagram_fail(text), instagram_status(), set_instagram_hidden(text, boolean)
  from public, anon, authenticated;
grant execute on function instagram_claim_sync(), instagram_save(jsonb, jsonb), instagram_fail(text) to service_role;
grant execute on function instagram_status(), set_instagram_hidden(text, boolean) to authenticated;
