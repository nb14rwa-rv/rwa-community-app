import { Icon } from '../components/Icon'
import { WhatsAppIcon } from '../components/WhatsAppIcon'
import { CONFIRM_WITHIN_DAYS, claimWhatsappUrl, type ClaimRow } from '../lib/claims'
import { formatDate } from '../lib/fees'

/** What a resident sees after claiming a payment: awaiting confirmation, or why it was not confirmed. */
export default function ClaimStatus({ pending, rejected, personName, houseNo }: {
  pending: ClaimRow[]; rejected: ClaimRow | null; personName: string; houseNo: string
}) {
  return (
    <>
      {pending.map((c) => (
        <div key={c.id} className="claim-status" role="status">
          <p className="claim-title">
            <span className="tag claim-tag"><Icon name="clock" size={14} /> Awaiting confirmation</span>
            Rs {c.amount}
          </p>
          <p className="muted claim-note">
            Submitted {formatDate(c.created_at.slice(0, 10))}. We confirm within {CONFIRM_WITHIN_DAYS} days.
            <br />Reference: <span className="claim-ref">{c.upi_ref}</span>
          </p>
          <a className="wa-btn press" target="_blank" rel="noopener noreferrer"
            href={claimWhatsappUrl({ personName, houseNo, amount: c.amount, reference: c.upi_ref })}>
            <WhatsAppIcon size={16} color="currentColor" /> Send receipt on WhatsApp
          </a>
        </div>
      ))}
      {rejected && (
        <p className="claim-rejected error" role="status">
          <Icon name="triangle-alert" size={18} />
          <span>Not confirmed: {rejected.reject_reason}. You can submit again.</span>
        </p>
      )}
    </>
  )
}
