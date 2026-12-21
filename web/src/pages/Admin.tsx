import { Link } from 'react-router-dom'
import { Icon } from '../components/Icon'
import AdminsSection from './AdminsSection'
import InvitesSection from './InvitesSection'
import ListingsSection from './ListingsSection'
import DonationsSection from './DonationsSection'
import PaymentClaimsSection from './PaymentClaimsSection'
import HouseholdRequestsSection from './HouseholdRequestsSection'
import './admin.css'

export default function Admin({ isSuper = false }: { isSuper?: boolean }) {
  return (
    <div className="admin-page">
      <h1><Icon name="shield-check" size={24} />Committee tasks</h1>
      <Link to="/reminders" className="claims-alert press">
        <Icon name="message-circle" size={22} />
        <span><strong>Reminders</strong><small>Who to chase, filters and the log</small></span>
        <Icon name="chevron-right" size={18} className="claims-alert-chev" />
      </Link>
      <PaymentClaimsSection />
      <InvitesSection />
      <HouseholdRequestsSection />
      <ListingsSection />
      <DonationsSection />
      <AdminsSection isSuper={isSuper} />
    </div>
  )
}
