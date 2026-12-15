import { Icon } from './Icon'
import { associationWhatsappHref } from '../lib/services'
import './fab.css'

/** Always-visible shortcut to message the association on WhatsApp. Mounted once, outside the route and sign-in gates. */
export default function WhatsAppFab() {
  return (
    <a className="wa-fab press" href={associationWhatsappHref()} target="_blank" rel="noopener noreferrer"
      aria-label="Chat with the association on WhatsApp">
      <Icon name="message-circle" size={28} />
    </a>
  )
}
