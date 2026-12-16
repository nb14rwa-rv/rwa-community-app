import { Icon } from '../components/Icon'
import AdminsSection from './AdminsSection'
import InvitesSection from './InvitesSection'
import ListingsSection from './ListingsSection'
import './admin.css'

export default function Admin({ isSuper = false }: { isSuper?: boolean }) {
  return (
    <div className="admin-page">
      <h1><Icon name="shield-check" size={24} />Committee tasks</h1>
      <InvitesSection />
      <ListingsSection />
      <AdminsSection isSuper={isSuper} />
    </div>
  )
}
