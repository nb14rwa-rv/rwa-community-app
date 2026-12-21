import { Icon } from '../components/Icon'
import type { IconName } from '../components/iconData'
import { formatRupees } from '../lib/dashboard'
import { pctOf, spendBand } from '../lib/budget'

export type FundOverview = {
  event_id: string | null; title: string; starts_on: string | null; closed: boolean; target: number | null; budget: number
  collected: number; spent: number; balance: number; donors: number; avg_gift: number; cash_share: number
  open_reimbursements: number; open_reimbursement_amount: number; cash_in_hand: number; last_expense_on: string | null
}

type Tone = 'good' | 'warn' | 'bad' | 'neutral'
function FundTile({ icon, label, big, note, tone = 'neutral', progress }: { icon: IconName; label: string; big: string; note: string; tone?: Tone; progress?: number | null }) {
  return (
    <div className={`tile tone-${tone}`}>
      <span className="tile-head">
        <span className="tile-chip"><Icon name={icon} size={16} /></span>
        <span className="tile-label">{label}</span>
      </span>
      <span className="tile-value">{big}</span>
      {progress !== null && progress !== undefined && (
        <span className="tile-bar" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, progress)}>
          <span style={{ width: `${Math.min(100, progress)}%` }} />
        </span>
      )}
      <span className="tile-caption">{note}</span>
    </div>
  )
}

/** Four short cards for one event (or general funds): collected vs target, spent vs budget, balance, needs attention. */
export default function EventFundCards({ row }: { row: FundOverview }) {
  const band = spendBand(row.spent, row.budget)
  const attention: string[] = []
  if (row.cash_in_hand > 0) attention.push(`${formatRupees(row.cash_in_hand)} cash not banked`)
  if (row.open_reimbursements > 0) attention.push(`${formatRupees(row.open_reimbursement_amount)} to pay back`)
  if (band === 'over') attention.push(`${formatRupees(row.spent - row.budget)} over budget`)
  const hasTarget = row.target !== null && row.target > 0
  const spentTone: Tone = band === 'over' ? 'bad' : band === 'near' ? 'warn' : 'neutral'
  return (
    <div className="tiles">
      <FundTile icon="indian-rupee" label="Collected" big={formatRupees(row.collected)}
        note={hasTarget ? `${pctOf(row.collected, row.target!)}% of ${formatRupees(row.target!)}` : `${row.donors} ${row.donors === 1 ? 'donor' : 'donors'}`}
        progress={hasTarget ? pctOf(row.collected, row.target!) : null} tone={hasTarget && row.collected >= row.target! ? 'good' : 'neutral'} />
      <FundTile icon="receipt" label="Spent" big={formatRupees(row.spent)}
        note={row.budget > 0 ? `${pctOf(row.spent, row.budget)}% of ${formatRupees(row.budget)}` : 'No budget set'}
        progress={row.budget > 0 ? pctOf(row.spent, row.budget) : null} tone={spentTone} />
      <FundTile icon="circle-check" label="Balance" big={formatRupees(row.balance)}
        note={row.closed ? 'Closed' : row.budget > 0 ? `${formatRupees(row.collected - row.budget)} after full budget` : `${row.donors} donors, avg ${formatRupees(row.avg_gift)}`}
        tone={row.balance < 0 ? 'bad' : 'neutral'} />
      <FundTile icon={attention.length ? 'triangle-alert' : 'badge-check'} label="Needs attention" big={String(attention.length)}
        note={attention.length ? attention.join(' · ') : 'All clear'} tone={attention.length ? 'warn' : 'good'} />
    </div>
  )
}
