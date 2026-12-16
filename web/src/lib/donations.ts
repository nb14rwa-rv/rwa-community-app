import type { PayMode } from './fees.ts'

export type DonationForm = {
  donorName: string
  amount: string
  mode: PayMode
  paidOn: string
  reference: string
  receiptNo: string
  receivedBy: string
  purpose: string
}

export const PURPOSE_MAX = 120

/** The first problem with a donation form, or null. The server re-checks every rule. */
export function validateDonation(f: DonationForm, hasPerson: boolean, today: string): string | null {
  const amount = Number(f.amount)
  if (!Number.isInteger(amount) || amount <= 0) return 'Enter the amount in whole rupees.'
  if (!hasPerson && !f.donorName.trim()) return 'Enter the donor name.'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.paidOn)) return 'Choose the donation date.'
  if (f.paidOn > today) return 'The donation date cannot be in the future.'
  if (f.mode === 'cash') {
    if (!f.receiptNo.trim()) return 'Enter the paper receipt number.'
    if (!f.receivedBy.trim()) return 'Enter who received the cash.'
  } else if (!f.reference.trim()) {
    return 'Enter the bank reference (UTR).'
  }
  if (f.purpose.trim().length > PURPOSE_MAX) return `The purpose can be at most ${PURPOSE_MAX} characters.`
  return null
}

/** One row of the `donations` table (reversals are negative rows pointing at the row they undo). */
export type DonationRow = {
  id: string
  batch_id: string
  donor_name: string
  house_no: string | null
  amount: number
  method: string
  paid_on: string
  purpose: string | null
  reverses_donation_id: string | null
  created_at: string
}

export type LedgerDonation = {
  batch_id: string
  donor_name: string
  house_no: string | null
  amount: number
  method: string
  paid_on: string
  purpose: string | null
  reversed: boolean
}

/** Turns table rows into one entry per donation: reversal rows are dropped and mark their original as reversed. Order is kept. */
export function donationLedger(rows: DonationRow[]): LedgerDonation[] {
  const reversed = new Set(rows.filter((r) => r.reverses_donation_id).map((r) => r.reverses_donation_id as string))
  return rows
    .filter((r) => !r.reverses_donation_id)
    .map((r) => ({
      batch_id: r.batch_id, donor_name: r.donor_name, house_no: r.house_no, amount: r.amount,
      method: r.method, paid_on: r.paid_on, purpose: r.purpose, reversed: reversed.has(r.id),
    }))
}
