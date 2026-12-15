import { BLOOD_GROUPS, donorBlocker, resolveShares, type ProfileForm } from '../lib/profileUtils'

/**
 * Occupation and blood group, each with its own sharing box directly underneath. Everything is optional. A box ticks
 * itself when its value is filled in (a person known to be under 18 is never listed as a donor); the person
 * can untick it, and then their choice stands.
 */
export default function ProfileFields({ value, onChange, age }: {
  value: ProfileForm; onChange: (v: ProfileForm) => void; age: number | null
}) {
  const share = resolveShares(value, age)
  const blocker = donorBlocker(value, age)
  return (
    <fieldset className="profile-fields">
      <legend>Work and blood group <span className="muted">(optional)</span></legend>

      <label>Occupation
        <input value={value.occupation} maxLength={60} onChange={(e) => onChange({ ...value, occupation: e.target.value })} autoComplete="off" placeholder="For example Doctor, Lawyer, Electrician" />
      </label>
      <label className="check-row">
        <input type="checkbox" checked={share.shareOcc} disabled={value.occupation.trim() === ''}
          onChange={(e) => onChange({ ...value, shareOcc: e.target.checked, occTouched: true })} />
        <span>Show their occupation in the resident Directory, so neighbours can find help</span>
      </label>

      <label>Blood group
        <select value={value.blood} onChange={(e) => onChange({ ...value, blood: e.target.value })}>
          <option value="">Not stated</option>
          {BLOOD_GROUPS.map((g) => <option key={g} value={g}>{g}</option>)}
        </select>
      </label>
      <label className="check-row">
        <input type="checkbox" checked={share.shareDonor} disabled={blocker !== null}
          onChange={(e) => onChange({ ...value, shareDonor: e.target.checked, donorTouched: true })} />
        <span>List them as an emergency blood donor in the resident Directory, with their mobile number</span>
      </label>
      {blocker && value.blood !== '' && <p className="profile-note" role="status">{blocker}</p>}

      <p className="muted profile-hint">Only signed-in residents and the committee see the Directory. Untick a box any time and the entry disappears at once.</p>
    </fieldset>
  )
}
