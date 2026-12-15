import { BLOOD_GROUPS, type ProfileForm } from '../lib/profileUtils'

/** Occupation, blood group and the two opt-ins. Everything is optional; sharing is off until someone switches it on. */
export default function ProfileFields({ value, onChange, age, hasPhone, whose = 'this person' }: {
  value: ProfileForm; onChange: (v: ProfileForm) => void; age: number | null; hasPhone: boolean; whose?: string
}) {
  const set = <K extends keyof ProfileForm>(k: K, v: ProfileForm[K]) => onChange({ ...value, [k]: v })
  const adult = age !== null && age >= 18
  const donorBlock = !value.blood ? 'Choose a blood group first.' : !adult ? 'Only people aged 18 or over can be listed. Add their age first.' : !hasPhone ? 'Add a mobile number first, so people can reach them.' : null
  return (
    <fieldset className="profile-fields">
      <legend>Work and blood group <span className="muted">(optional)</span></legend>
      <label>Occupation
        <input value={value.occupation} maxLength={60} onChange={(e) => set('occupation', e.target.value)} autoComplete="off" placeholder="For example Doctor, Lawyer, Electrician" />
      </label>
      <label>Blood group
        <select value={value.blood} onChange={(e) => onChange({ ...value, blood: e.target.value, shareDonor: e.target.value ? value.shareDonor : false })}>
          <option value="">Not stated</option>
          {BLOOD_GROUPS.map((g) => <option key={g} value={g}>{g}</option>)}
        </select>
      </label>
      <label className="check-row">
        <input type="checkbox" checked={value.shareOcc} disabled={value.occupation.trim() === ''} onChange={(e) => set('shareOcc', e.target.checked)} />
        <span>List {whose}&apos;s occupation in the resident Directory, so neighbours can find help.</span>
      </label>
      <label className="check-row">
        <input type="checkbox" checked={value.shareDonor && donorBlock === null} disabled={donorBlock !== null} onChange={(e) => set('shareDonor', e.target.checked)} />
        <span>List {whose} as an emergency blood donor in the resident Directory, with a mobile number.</span>
      </label>
      {donorBlock && <p className="muted profile-hint">{donorBlock}</p>}
      <p className="muted profile-hint">Only signed-in residents and the committee see the Directory. Switch these off any time and the entry disappears at once.</p>
    </fieldset>
  )
}
