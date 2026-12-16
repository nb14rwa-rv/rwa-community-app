import type { CSSProperties } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Icon } from '../components/Icon'
import type { IconName } from '../components/iconData'
import { useDashboard } from '../lib/useDashboard'
import { formatDate } from '../lib/fees'
import { headlineTiles, isStale } from '../lib/dashboard'
import type { Headline, HeadlineTile, Overview } from '../lib/dashboard'
import DonutChart from './DonutChart'
import CollectionsTab from './CollectionsTab'
import DonationsCard from './DonationsCard'
import './subscription.css'
import './dashboard.css'

type Tab = 'overview' | 'collections'

export default function Dashboard() {
  const data = useDashboard()
  const [params, setParams] = useSearchParams()
  const tab: Tab = params.get('tab') === 'collections' ? 'collections' : 'overview'
  const selectTab = (t: Tab) => {
    const next = new URLSearchParams(params)
    if (t === 'collections') next.set('tab', 'collections')
    else next.delete('tab')
    setParams(next, { replace: true })
  }
  const { status, error, overview, headline, collections, overdue, recordedUntil, reminders, retry } = data

  return (
    <div className="dashboard">
      <h1>Dashboard</h1>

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
          <div className="seg glass" role="tablist" style={{ '--seg-i': tab === 'collections' ? 1 : 0 } as CSSProperties}>
            <span className="seg-indicator" aria-hidden="true" />
            <button role="tab" className="seg-tab" id="tab-overview" aria-selected={tab === 'overview'} aria-controls="panel-dash" onClick={() => selectTab('overview')}>Overview</button>
            <button role="tab" className="seg-tab" id="tab-collections" aria-selected={tab === 'collections'} aria-controls="panel-dash" onClick={() => selectTab('collections')}>Collections</button>
          </div>
          <div role="tabpanel" id="panel-dash" aria-labelledby={`tab-${tab}`}>
            {tab === 'overview'
              ? <OverviewTab overview={overview} headline={headline} />
              : <CollectionsTab collections={collections} overdue={overdue} recordedUntil={recordedUntil} daysStale={headline?.days_stale ?? null} reminders={reminders} />}
          </div>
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
    <div className={`tile tone-${tile.tone}`}>
      <Icon name={TILE_ICON[tile.key] ?? 'circle-check'} size={20} className="tile-icon" />
      <span className={tile.value.length > 12 ? 'tile-value tile-value-long' : 'tile-value'}>{tile.value}</span>
      <span className="tile-label">{tile.label}</span>
      <span className="tile-caption">{tile.caption}</span>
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
      <DonationsCard />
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
