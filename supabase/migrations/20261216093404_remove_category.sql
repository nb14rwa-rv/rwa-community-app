-- Admins can see every category with how many businesses use it, and remove one, moving its businesses to another
-- approved category in the same step (design: docs/superpowers/specs/2026-12-16-listing-categories-design.md, addendum).

create function admin_categories()
returns table (slug text, label text, status text, listing_count bigint)
language sql stable security definer set search_path = public as $$
  select c.slug, c.label, c.status, (select count(*) from business_listings l where l.category = c.slug)
    from listing_categories c
   where is_admin()
   order by c.sort_order, c.label;
$$;

-- Returns how many businesses were moved. 'other' is the fallback for rejected suggestions and cannot be removed.
create function remove_category(p_slug text, p_move_to text default null) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_count integer;
begin
  if not is_admin() then raise exception 'not allowed: admins only'; end if;
  if p_slug = 'other' then raise exception 'the Other category cannot be removed'; end if;
  if not exists (select 1 from listing_categories where slug = p_slug) then
    raise exception 'that category does not exist';
  end if;
  select count(*) into v_count from business_listings where category = p_slug;
  if v_count > 0 then
    if p_move_to is null or p_move_to = p_slug then
      raise exception 'choose another category to move % business(es) to', v_count;
    end if;
    if not exists (select 1 from listing_categories where slug = p_move_to and status = 'approved') then
      raise exception 'choose an approved category to move the businesses to';
    end if;
    update business_listings set category = p_move_to where category = p_slug;
  end if;
  delete from listing_categories where slug = p_slug;
  perform log_action('category_removed', 'listing_categories', p_slug,
                     jsonb_build_object('moved', v_count, 'moved_to', case when v_count > 0 then p_move_to end));
  return v_count;
end $$;

revoke execute on function admin_categories(), remove_category(text, text) from public, anon;
grant execute on function admin_categories(), remove_category(text, text) to authenticated;
