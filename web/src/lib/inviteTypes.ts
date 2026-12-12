export type InviteStatus = 'none' | 'sent' | 'redeemed' | 'expired' | 'revoked'

/** A row from list_person_invites. */
export type InvitePerson = {
  person_id: string
  full_name: string
  house_no: string
  linked: boolean
  invite_id: string | null
  channel: 'link' | 'qr' | null
  status: InviteStatus
  expires_at: string | null
  redeemed_at?: string | null
}
