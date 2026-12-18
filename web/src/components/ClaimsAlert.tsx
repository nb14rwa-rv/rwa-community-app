import { Link } from 'react-router-dom'
import { Icon } from './Icon'
import { usePendingClaimCount } from '../lib/pendingClaims'
import './claimsalert.css'

/** Admins: a one-tap card to the payment claims waiting for confirmation. Shows nothing when there are none. */
export default function ClaimsAlert({ isAdmin }: { isAdmin: boolean }) {
  const n = usePendingClaimCount(isAdmin)
  if (!isAdmin || n === 0) return null
  return (
    <Link to="/admin" className="claims-alert press" role="status">
      <Icon name="indian-rupee" size={22} />
      <span><strong>{n} payment {n === 1 ? 'claim' : 'claims'} waiting</strong><small>Tap to confirm or reject</small></span>
      <Icon name="chevron-right" size={18} className="claims-alert-chev" />
    </Link>
  )
}
