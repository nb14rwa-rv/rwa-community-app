import { ASSOCIATION_WHATSAPP } from './services.ts'

export type ClaimStatus = 'pending' | 'confirmed' | 'rejected'
export type ClaimRow = {
  id: string
  person_id: string
  amount: number
  upi_ref: string
  paid_on: string
  status: ClaimStatus
  reject_reason: string | null
  created_at: string
}
export type ClaimForm = { amount: string; reference: string; paidOn: string }

/** Shown to residents as "we confirm within N days"; display text only, nothing expires. */
export const CONFIRM_WITHIN_DAYS = 7

/** Mirrors submit_payment_claim's rules so the form can explain a problem before the server does. */
export function validateClaim(f: ClaimForm, claimable: number, today: string): string | null {
  const amount = Number(f.amount)
  if (!Number.isInteger(amount) || amount <= 0) return 'Enter the amount in whole rupees.'
  if (amount > claimable) return `The amount is more than the unclaimed dues (Rs ${claimable}).`
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.paidOn)) return 'Choose the payment date.'
  if (f.paidOn > today) return 'The payment date cannot be in the future.'
  if (f.reference.trim().replace(/[^A-Za-z0-9]/g, '').length < 6) {
    return 'Enter the transaction reference from your payment app (at least 6 letters or digits).'
  }
  return null
}

export function pendingTotal(claims: ClaimRow[], personId: string): number {
  return claims.reduce((s, c) => (c.person_id === personId && c.status === 'pending' ? s + c.amount : s), 0)
}

export function claimableAmount(due: number, claims: ClaimRow[], personId: string): number {
  return Math.max(0, due - pendingTotal(claims, personId))
}

/** The person's newest rejected claim, only while they have nothing pending. */
export function latestRejected(claims: ClaimRow[], personId: string): ClaimRow | null {
  const mine = claims.filter((c) => c.person_id === personId)
  if (mine.some((c) => c.status === 'pending')) return null
  const rejected = mine.filter((c) => c.status === 'rejected')
  if (rejected.length === 0) return null
  return rejected.reduce((a, b) => (b.created_at > a.created_at ? b : a))
}

export function claimAgeDays(createdAt: string, now: Date): number {
  return Math.floor((now.getTime() - new Date(createdAt).getTime()) / 86_400_000)
}

export function isOverdueClaim(createdAt: string, now: Date): boolean {
  return claimAgeDays(createdAt, now) > CONFIRM_WITHIN_DAYS
}

/** Opens the committee WhatsApp chat with the claim details, so the resident can attach their UPI receipt. */
export function claimWhatsappUrl(a: { personName: string; houseNo: string; amount: number; reference: string }): string {
  const text =
    `Hello, I have paid Rs ${a.amount} for door ${a.houseNo} (${a.personName}). ` +
    `UPI reference: ${a.reference}. My UPI receipt is attached.`
  return `https://wa.me/${ASSOCIATION_WHATSAPP}?text=${encodeURIComponent(text)}`
}

/** The committee number as people read it: +91 97313 44233. */
export function committeeWhatsappDisplay(): string {
  const n = ASSOCIATION_WHATSAPP
  return `+${n.slice(0, 2)} ${n.slice(2, 7)} ${n.slice(7)}`
}
