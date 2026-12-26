import { Link } from 'react-router-dom'
import { Icon } from '../components/Icon'
import ClaimsAlert from '../components/ClaimsAlert'
import type { IconName } from '../components/iconData'
import { useDashboard } from '../lib/useDashboard'
import { formatDate } from '../lib/fees'
import { headlineTiles, isStale } from '../lib/dashboard'
import type { Headline, HeadlineTile, Overview } from '../lib/dashboard'
import DonutChart from './DonutChart'
import CollectionsTab from './CollectionsTab'
import { indexReminders } from '../lib/reminders'
import RoadsCard from './RoadsCard'
import DonationsOverview from './DonationsOverview'
import DemographicsCard from './DemographicsCard'
import './subscription.css'
import './dashboard.css'

/** `verified` is true when the admin is also a resident: they get a card to their own door's dues (/home). */
export default function Dashboard({ verified = false }: { verified?: boolean }) {
  const data = useDashboard()
  const { status, error, overview, headline, collections, overdue, recordedUntil, reminders, retry } = data

  return (
    <div className="dashboard">
      <h1>Dashboard</h1>
      <ClaimsAlert isAdmin />
      {verified && (
        <Link to="/home" className="claims-alert press">
          <Icon name="house" size={22} />
          <span><strong>Your dues</strong><small>Your own door: subscription and payments</small></span>
          <Icon name="chevron-right" size={18} className="claims-alert-chev" />
        </Link>
      )}

      {status === 'loading' && (
        <div className="member-list" role="status" aria-busy="true" aria-label="Loading dashboard">
          {Array.from({ length: 3 }, (_, i) => <div key={i} className="member-card skeleton" aria-hidden="true" />)}
          <span className="visually-hidden">Loading dashboard</span>
        </div>
      )}

      {status === 'error' && (
        <div className="card" role="alert">
          {typeof navigator !== 'undefined' && !navigator.onLine
            ? <p>Needs a connection to load the dashboard.</p>
            : <p className="error">{error}</p>}
          <button onClick={retry}>Retry</button>
        </div>
      )}

      {status === 'ready' && !overview && <p className="muted">You don't have access to this page.</p>}

      {status === 'ready' && overview && (
        <>
          {recordedUntil && (
            <p className={headline && isStale(headline.days_stale) ? 'stale-note' : 'muted'}>
              Payments recorded up to {formatDate(recordedUntil)}
            </p>
          )}
          <OverviewTab overview={overview} headline={headline} />
          <RemindersCard overdue={overdue} reminders={reminders} />
          <CollectionsTab collections={collections} recordedUntil={recordedUntil} daysStale={headline?.days_stale ?? null} />
          <RoadsCard years={collections.map((c) => c.year)} />
        </>
      )}
    </div>
  )
}

const TILE_ICON: Record<string, IconName> = {
  collected: 'indian-rupee',
  outstanding: 'triangle-alert',
  members: 'house',
  signedin: 'users',
  heads: 'badge-check',
  needs: 'inbox',
}

function Tile({ tile }: { tile: HeadlineTile }) {
  return (
    <div className={`tile tone-${tile.tone}`} title={tile.caption}>
      <span className="tile-head">
        <span className="tile-chip"><Icon name={TILE_ICON[tile.key] ?? 'circle-check'} size={16} /></span>
        <span className="tile-label">{tile.short}</span>
      </span>
      <span className="tile-value">{tile.big}</span>
      {tile.progress !== null && (
        <span className="tile-bar" role="progressbar" aria-label={tile.short} aria-valuemin={0} aria-valuemax={100} aria-valuenow={tile.progress}>
          <span style={{ width: `${tile.progress}%` }} />
        </span>
      )}
      <span className="tile-caption">{tile.note}</span>
    </div>
  )
}

function OverviewTab({ overview: o, headline }: { overview: Overview; headline: Headline | null }) {
  return (
    <>
      {headline && (
        <div className="tiles">
          {headlineTiles(headline).map((t) => <Tile key={t.key} tile={t} />)}
        </div>
      )}
      <DonationsOverview />
      <DemographicsCard />
      <DonutChart
        title="Membership"
        slices={[
          { label: 'Life members', value: o.members_lm, tone: 'accent' },
          { label: 'Tenants', value: o.members_am, tone: 'good' },
        ]}
      />
    </>
  )
}

/** One card linking to the Reminders page, with the two numbers that matter: doors to chase and doors never reminded. */
function RemindersCard({ overdue, reminders }: { overdue: { house_no: string }[]; reminders: Parameters<typeof indexReminders>[0] }) {
  const idx = indexReminders(reminders)
  const never = overdue.filter((d) => !idx.byDoor[d.house_no]).length
  return (
    <Link to="/reminders" className="claims-alert press">
      <Icon name="message-circle" size={22} />
      <span><strong>Reminders</strong><small>{overdue.length} doors to chase, {never} never reminded</small></span>
      <Icon name="chevron-right" size={18} className="claims-alert-chev" />
    </Link>
  )
}
