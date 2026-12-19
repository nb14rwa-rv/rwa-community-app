import type { DobInput } from '../lib/dob'

const pad = (n: number) => String(n).padStart(2, '0')

/** Date of birth, or just the year when that is all the family knows (saved as 1 Jan and shown as "about <year>"). */
export default function DobField({ value, onChange }: { value: DobInput; onChange: (v: DobInput) => void }) {
  const now = new Date()
  const max = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
  const yearOnly = value.mode === 'year'
  return (
    <div className="dob-field">
      {yearOnly ? (
        <label>Year of birth
          <input inputMode="numeric" pattern="[0-9]*" maxLength={4} placeholder="e.g. 1984" value={value.year}
            onChange={(e) => onChange({ ...value, year: e.target.value.replace(/\D/g, '').slice(0, 4) })} />
        </label>
      ) : (
        <label>Date of birth
          <input type="date" max={max} value={value.date} onChange={(e) => onChange({ ...value, date: e.target.value })} />
        </label>
      )}
      <label className="check-row">
        <input type="checkbox" checked={yearOnly}
          onChange={(e) => onChange(e.target.checked
            ? { mode: 'year', date: '', year: value.date.slice(0, 4) }
            : { mode: 'date', date: '', year: '' })} />
        <span>I only know the year</span>
      </label>
    </div>
  )
}
