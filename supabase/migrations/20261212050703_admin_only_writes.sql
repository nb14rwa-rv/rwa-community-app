-- Admin-only writes: no resident write paths remain.
-- Spec: docs/superpowers/specs/2026-12-12-invite-link-signin-design.md ("Write policy: admins only").
--
-- Audit of what `authenticated` could write before this migration (scratch DB, all migrations applied):
--   Table privileges (insert/update/delete): every public table, but each is gated by an `*_admin`
--   (is_admin()) policy, a capability policy (person_identifiers_cap -> has_capability(), admin only) or an
--   admin-only insert policy (committee_propose, admin_capabilities_propose). The one non-admin write
--   policy was `people_update_self` (+ a column-level UPDATE grant on people). Removed below.
--   State-changing SECURITY DEFINER functions executable by authenticated:
--     claim_house            any signed-in user with a house invite code -> executable by the owner only
--     approve_claim          admin OR the house's primary contact (tenant claims) -> admin only
--     reject_claim           already admin only (re-created unchanged in effect; kept for symmetry)
--     approve_committee_role, approve_capability, set_household_no, set_house_head,
--     confirm_proposed_heads all check is_admin() -> unchanged, intentional (admin-gated).
--   Read-only helpers/RPCs (is_admin, directory, my_fee_status, household_*, dashboard_*, ...) write nothing.
--   log_action is already revoked from authenticated.
-- Intentional exception to come: redeem_invite (added in a later migration).

-- People: residents can no longer edit their own row. Only people_admin (is_admin()) applies.
drop policy people_update_self on people;
-- The column-level UPDATE grant made the policy above reachable; replace it with a table-level
-- grant so the people_admin policy works for admins. Non-admins are blocked by RLS (0 rows), not by grant.
revoke update on people from authenticated;
grant update on people to authenticated;

-- claim_house stays in the schema but only the table owner can run it (the invite-code flow is replaced).
revoke execute on function claim_house(text, text, household_role, text, text) from public, anon, authenticated;

-- approve_claim: admins only (primary-contact branch removed; all other logic and audit calls unchanged).
create or replace function approve_claim(p_claim_id uuid, p_person_id uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare c house_claims; v_person uuid; v_has_contact boolean;
begin
  select * into c from house_claims where id = p_claim_id and status = 'pending' for update;
  if not found then raise exception 'claim not found or already handled'; end if;

  if not is_admin() then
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

-- reject_claim already checks is_admin() only; re-created with the same body so this migration states the rule.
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
