-- door_status(): for every door, its roads and the current financial year's subscription colour, for any signed-in verified
-- resident or admin. Decided 2026-12-18 (docs/superpowers/specs/2026-12-18-directory-merge-design.md): neighbours see only
-- a colour (paid / unpaid / none = grey), never an amount, a name or who on the door has not paid.
--   * Same rule as household_cards().sub_status (20261215064637): paid only when every charged payer on the door has paid,
--     unpaid if any has not, none when the door has no such charge (vacant, not charged, ended membership only).
-- Never public: no grant to anon.

create function door_status()
returns table (house_no text, main_road text, cross_road text, sub_status text)
language sql stable security definer set search_path = public as $$
  select h.house_no, h.main_road, h.cross_road,
    (select case when count(*) = 0 then 'none'
                 when bool_and(c.paid) then 'paid'
                 else 'unpaid' end
       from (select coalesce((select sum(pay.amount) from payments pay where pay.charge_id = fc.id), 0) >= fc.amount as paid
               from fee_charges fc
              where fc.house_no = h.house_no and fc.fee_type = 'subscription' and fc.year = current_fy()
                and (exists (select 1 from rwa_memberships m
                              where m.person_id = fc.person_id and m.house_no = h.house_no and m.ended_on is null)
                     or not exists (select 1 from rwa_memberships m
                                     where m.person_id = fc.person_id and m.house_no = h.house_no))) c)
  from houses h
  where is_verified_resident() or is_admin()
  order by h.house_no;
$$;

revoke execute on function door_status() from public, anon;
grant execute on function door_status() to authenticated;
