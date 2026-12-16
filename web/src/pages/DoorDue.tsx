import { Link } from 'react-router-dom'
import { useHouseholdFees } from '../lib/useHouseholdFees'
import SubscriptionTab from './SubscriptionTab'
import { Icon } from '../components/Icon'
import './subscription.css'

/** One door's subscription (amount due, UPI QR, payment note) for its own household. Mount keyed by door. */
export default function DoorDue({ houseNo }: { houseNo: string }) {
  const fees = useHouseholdFees(houseNo)
  return (
    <section className="card surface">
      <h2>Door {houseNo}</h2>
      <SubscriptionTab fees={fees} />
      <p>
        <Link className="btn-icon press link-btn secondary" to={`/door?no=${encodeURIComponent(houseNo)}&tab=family`}>
          <Icon name="users" size={18} />Family and details
        </Link>
      </p>
    </section>
  )
}
