// Residents ask the committee to add or remove a family member (see request_household_change in the database).

export type ChangeKind = 'add' | 'remove'
export type ChangeStatus = 'pending' | 'approved' | 'rejected' | 'cancelled'

export type ChangeRequest = {
  id: string
  house_no: string
  kind: ChangeKind
  full_name: string
  status: ChangeStatus
  requested_at: string
  decided_at: string | null
  decision_note: string | null
}

/** One line for a request, e.g. "Add Asha Rao" or "Remove Ravi K". */
export function requestTitle(r: { kind: ChangeKind; full_name: string }): string {
  return `${r.kind === 'add' ? 'Add' : 'Remove'} ${r.full_name}`
}

export const STATUS_LABEL: Record<ChangeStatus, string> = {
  pending: 'Waiting for the committee',
  approved: 'Approved',
  rejected: 'Not approved',
  cancelled: 'Cancelled',
}

/** What the admin should weigh before approving a removal. */
export function removalWarning(r: { kind: ChangeKind; is_head?: boolean; is_member?: boolean }): string | null {
  if (r.kind !== 'remove') return null
  if (r.is_head && r.is_member) return 'Head of family and an RWA member: approving ends their membership.'
  if (r.is_head) return 'Head of family: approving clears the head of family for this door.'
  if (r.is_member) return 'An RWA member: approving ends their membership today.'
  return null
}
