import { useState } from 'react'
import { Icon } from './Icon'
import { WhatsAppIcon } from './WhatsAppIcon'
import { inviteRequestMessage, supportWhatsAppUrl, validateInviteRequest } from '../lib/invite'
import { matchDoor } from '../lib/households'
import { useDoors } from '../lib/useDoors'
import { ASSOCIATION_WHATSAPP } from '../lib/services'

/**
 * "Ask the committee for an invite": collects door (required), name and mobile (optional) and opens WhatsApp with
 * them already in the message. The app cannot know these for someone who is not linked yet, so the person types them.
 */
export default function RequestInvite({ defaultName = '', startOpen = false }: { defaultName?: string; startOpen?: boolean }) {
  const number = ASSOCIATION_WHATSAPP
  const [open, setOpen] = useState(startOpen)
  const [name, setName] = useState(defaultName)
  const [door, setDoor] = useState('')
  const [mobile, setMobile] = useState('')
  const [error, setError] = useState<string | null>(null)
  const doors = useDoors()

  function send(e: React.FormEvent) {
    e.preventDefault()
    const problem = validateInviteRequest({ door, mobile })
    if (problem) { setError(problem); return }
    // With the door list loaded, "91 a" becomes "91A" and a door that does not exist is caught here.
    const canonical = doors.length > 0 ? matchDoor(door, doors) : door.trim()
    if (!canonical) { setError(`There is no door "${door.trim()}". Pick one from the suggestions.`); return }
    setDoor(canonical)
    setError(null)
    const url = supportWhatsAppUrl(number, inviteRequestMessage({ name, door: canonical, mobile, origin: window.location.origin }))
    if (url) window.open(url, '_blank', 'noopener,noreferrer')
  }

  if (!open) {
    return (
      <button type="button" className="wa-btn block press" onClick={() => setOpen(true)}>
        <WhatsAppIcon size={20} color="currentColor" />Need an invite? Ask the committee
      </button>
    )
  }
  return (
    <form className="request-invite" onSubmit={send}>
      <p className="muted">Tell us who you are and we will send your invite link on WhatsApp.</p>
      <label>Your name (optional)
        <input value={name} autoComplete="name" onChange={(e) => setName(e.target.value)} />
      </label>
      <label>Door number
        <input list="request-doors" value={door} autoComplete="off" placeholder="for example 91A" onChange={(e) => { setDoor(e.target.value); setError(null) }} />
      </label>
      <datalist id="request-doors">{doors.map((d) => <option key={d} value={d} />)}</datalist>
      <label>Mobile number (optional)
        <input value={mobile} inputMode="tel" autoComplete="tel" onChange={(e) => { setMobile(e.target.value); setError(null) }} />
      </label>
      {error && <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{error}</span></p>}
      <button type="submit" className="wa-btn block press"><WhatsAppIcon size={20} color="currentColor" />Send request on WhatsApp</button>
    </form>
  )
}
