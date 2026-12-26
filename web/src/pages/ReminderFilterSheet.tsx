import { useEffect, useState } from 'react'
import BottomSheet from '../components/BottomSheet'
import { EMPTY_REMINDER_FILTERS, type ReminderFilters, type ReminderStatusFilter } from '../lib/reminders'

const YEARS = [{ v: 0, label: 'Any' }, { v: 2, label: '2 or more' }, { v: 3, label: '3 or more' }, { v: 4, label: 'All 4' }]
const AMOUNT = [{ v: 0, label: 'Any' }, { v: 1000, label: 'Rs 1,000+' }, { v: 2500, label: 'Rs 2,500+' }, { v: 5000, label: 'Rs 5,000+' }]
const STATUS: { v: ReminderStatusFilter; label: string }[] = [
  { v: 'never', label: 'Never reminded' },
  { v: 'gap14', label: 'Not in 14 days' },
  { v: 'gap30', label: 'Not in 30 days' },
  { v: 'repeat', label: 'Reminded 2+ times' },
  { v: 'paid_since', label: 'Paid since last reminder' },
]
const toggle = <T,>(list: T[], v: T): T[] => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])

/** Filters for the Reminders work list in a bottom sheet. Nothing changes until Apply. */
export default function ReminderFilterSheet({ open, onClose, roads, value, onApply }: {
  open: boolean; onClose: () => void; roads: string[]; value: ReminderFilters; onApply: (f: ReminderFilters) => void
}) {
  const [draft, setDraft] = useState<ReminderFilters>(value)
  useEffect(() => { if (open) setDraft(value) }, [open, value])
  const chip = (on: boolean, label: string, onClick: () => void) => (
    <button key={label} type="button" className={on ? 'chip on press' : 'chip press'} aria-pressed={on} onClick={onClick}>{label}</button>
  )
  return (
    <BottomSheet open={open} title="Filter reminders" onClose={onClose}>
      {roads.length > 0 && (
        <fieldset className="filter-group"><legend>Road</legend>
          <div className="filter-chips">{roads.map((r) => chip(draft.roads.includes(r), r, () => setDraft({ ...draft, roads: toggle(draft.roads, r) })))}</div>
        </fieldset>
      )}
      <fieldset className="filter-group"><legend>Years owed</legend>
        <div className="filter-chips">{YEARS.map((o) => chip(draft.minYears === o.v, o.label, () => setDraft({ ...draft, minYears: o.v })))}</div>
      </fieldset>
      <fieldset className="filter-group"><legend>Amount owed</legend>
        <div className="filter-chips">{AMOUNT.map((o) => chip(draft.minAmount === o.v, o.label, () => setDraft({ ...draft, minAmount: o.v })))}</div>
      </fieldset>
      <fieldset className="filter-group"><legend>Reminder</legend>
        <div className="filter-chips">{STATUS.map((o) => chip(draft.status.includes(o.v), o.label, () => setDraft({ ...draft, status: toggle(draft.status, o.v) })))}</div>
      </fieldset>
      <div className="filter-actions">
        <button type="button" className="secondary press" onClick={() => setDraft(EMPTY_REMINDER_FILTERS)}>Clear</button>
        <button type="button" className="press" onClick={() => { onApply(draft); onClose() }}>Apply</button>
      </div>
    </BottomSheet>
  )
}
