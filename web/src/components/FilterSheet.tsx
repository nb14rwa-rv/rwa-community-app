import { useEffect, useState } from 'react'
import BottomSheet from './BottomSheet'
import { cleanAge } from '../lib/phone'
import { EMPTY_FILTERS, ageRangeError, type AgeBand, type Filters, type PayStatus } from '../lib/directoryFilter'

type Options = { roads: string[]; blood: string[]; professions: string[] }

const STATUS: { v: PayStatus; label: string }[] = [{ v: 'paid', label: 'Paid' }, { v: 'unpaid', label: 'Not paid' }, { v: 'none', label: 'No subscription due' }]
const GENDER = [{ v: 'F', label: 'Women' }, { v: 'M', label: 'Men' }, { v: 'O', label: 'Other' }]
const AGE: { v: AgeBand; label: string }[] = [{ v: 'u18', label: 'Under 18' }, { v: '18-39', label: '18 to 39' }, { v: '40-59', label: '40 to 59' }, { v: '60+', label: '60 and over' }]

/** Digits only; blank means no bound. */
const toAge = (s: string): number | null => { const d = cleanAge(s); return d === '' ? null : Number(d) }
const toggle = <T,>(list: T[], v: T): T[] => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])

/** Multi-select filters in a bottom sheet. Nothing changes the list until Apply; Clear empties every choice in the sheet. */
export default function FilterSheet({ open, onClose, options, value, onApply, isAdmin }: {
  open: boolean; onClose: () => void; options: Options; value: Filters; onApply: (f: Filters) => void; isAdmin: boolean
}) {
  const [draft, setDraft] = useState<Filters>(value)
  // Each time the sheet opens it starts from what is applied now.
  useEffect(() => { if (open) setDraft(value) }, [open, value])

  const group = <K extends Exclude<keyof Filters, 'ageRange' | 'noMobile'>>(title: string, key: K, items: { v: Filters[K][number]; label: string }[]) =>
    items.length === 0 ? null : (
      <fieldset className="filter-group">
        <legend>{title}</legend>
        <div className="filter-chips">
          {items.map((it) => {
            const on = (draft[key] as unknown[]).includes(it.v)
            return (
              <button key={String(it.v)} type="button" className={on ? 'chip on press' : 'chip press'} aria-pressed={on}
                onClick={() => setDraft({ ...draft, [key]: toggle(draft[key] as unknown[], it.v) })}>{it.label}</button>
            )
          })}
        </div>
      </fieldset>
    )
  const rangeError = ageRangeError(draft.ageRange)
  const same = <T extends string>(xs: T[]) => xs.map((v) => ({ v, label: v }))

  return (
    <BottomSheet open={open} title="Filter" onClose={onClose}>
      {group('Road', 'roads', same(options.roads))}
      {group('Blood group (donors)', 'blood', same(options.blood))}
      {group('Profession', 'professions', same(options.professions))}
      {isAdmin && group('Subscription', 'status', STATUS)}
      {isAdmin && group('Gender', 'gender', GENDER)}
      {isAdmin && group('Age', 'ageBands', AGE)}
      {isAdmin && (
        <fieldset className="filter-group">
          <legend>Mobile number</legend>
          <div className="filter-chips">
            <button type="button" className={draft.noMobile ? 'chip on press' : 'chip press'} aria-pressed={draft.noMobile}
              onClick={() => setDraft({ ...draft, noMobile: !draft.noMobile })}>No mobile on file</button>
          </div>
        </fieldset>
      )}
      {isAdmin && (
        <fieldset className="filter-group">
          <legend>Age range</legend>
          <div className="filter-chips">
            <label>From
              <input inputMode="numeric" pattern="[0-9]*" maxLength={3} value={draft.ageRange.min ?? ''}
                onChange={(e) => setDraft({ ...draft, ageRange: { ...draft.ageRange, min: toAge(e.target.value) } })} />
            </label>
            <label>To
              <input inputMode="numeric" pattern="[0-9]*" maxLength={3} value={draft.ageRange.max ?? ''}
                onChange={(e) => setDraft({ ...draft, ageRange: { ...draft.ageRange, max: toAge(e.target.value) } })} />
            </label>
          </div>
          {rangeError && <p role="alert" className="error">{rangeError}</p>}
        </fieldset>
      )}
      <div className="filter-actions">
        <button type="button" className="secondary press" onClick={() => setDraft(EMPTY_FILTERS)}>Clear</button>
        <button type="button" className="press" disabled={rangeError !== null} onClick={() => { onApply(draft); onClose() }}>Apply</button>
      </div>
    </BottomSheet>
  )
}
