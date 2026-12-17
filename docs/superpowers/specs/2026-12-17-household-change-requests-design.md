# Family changes sent for admin approval (2026-12-17)

## Why
Residents add and remove family members on their own household page. The committee wants to approve those changes first, so
the roll stays accurate (the roll drives fees, the Directory and the public door lookup).

## Decision
- A resident's **add** or **remove** of a family member is a request (`household_change_requests`), not a change. An admin approves
  or rejects it in Admin, under "Family changes". Approving runs `add_household_member` / `remove_household_member`.
- `add_household_member` and `remove_household_member` are now admin-only. Before this, a resident called them directly.
  `request_household_change`, `cancel_household_change`, `decide_household_change` and `pending_household_changes` are the new path.
- **Editing** a member's details (name, age, relation, mobile, work, blood group) stays direct. Only add and remove are gated.
- Limits: at most 10 pending requests per door, the 20-people cap per door now applies at request time, and the same name or
  the same pending removal cannot be requested twice. A person who has signed in cannot be requested for removal.
- A rejected request keeps an optional note the household can read. A household sees only its own requests; admins see all.
- Approving a removal of the head of family or an RWA member ends that record (as any admin removal does); Admin shows a warning first.
- The request form for a resident has no work/blood-group fields (the person does not exist yet); they use Edit after approval.

## Not in scope
No notification to residents (they see status on their household page), no request for edits, no admin-side bulk approve.

## Approaches considered
1. Gate the existing functions with a "needs approval" flag. Rejected: the same function would behave two ways.
2. Request table plus admin-only direct functions (chosen): one clear path per role, and a resident cannot bypass approval by calling the RPC.
