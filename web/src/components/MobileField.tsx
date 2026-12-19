import type { PhoneInfo } from '../lib/mobileField'

/** Optional mobile number box shared by the payment, claim and donation forms. Hidden when the server says this person cannot be edited. */
export default function MobileField({ info, value, onChange }: { info: PhoneInfo | null; value: string; onChange: (v: string) => void }) {
  if (!info || !info.can_edit) return null
  const hint = info.number
    ? 'From our records. Change it if it is wrong.'
    : info.has_number && info.last4
      ? `We have a number ending ${info.last4}. Type a new one to replace it.`
      : 'For committee calls and WhatsApp.'
  return (
    <label>Mobile number (optional)
      <input type="tel" inputMode="numeric" autoComplete="tel-national" value={value} onChange={(e) => onChange(e.target.value)} />
      <small className="muted">{hint}</small>
    </label>
  )
}
