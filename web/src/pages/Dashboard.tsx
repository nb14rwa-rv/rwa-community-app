import type { CSSProperties } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Icon } from '../components/Icon'
import type { IconName } from '../components/iconData'
import { useCountUp } from '../lib/useCountUp'
import { useDashboard } from '../lib/useDashboard'
import { formatDate } from '../lib/fees'
import type { Overview } from '../lib/dashboard'
import DonutChart from './DonutChart'
import CollectionsTab from './CollectionsTab'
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
  const { status, error, overview, collections, overdue, recordedUntil, retry } = data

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
          {recordedUntil && <p className="muted">Payments recorded up to {formatDate(recordedUntil)}</p>}
          <div className="seg glass" role="tablist" style={{ '--seg-i': tab === 'collections' ? 1 : 0 } as CSSProperties}>
            <span className="seg-indicator" aria-hidden="true" />
            <button role="tab" className="seg-tab" id="tab-overview" aria-selected={tab === 'overview'} aria-controls="panel-dash" onClick={() => selectTab('overview')}>Overview</button>
            <button role="tab" className="seg-tab" id="tab-collections" aria-selected={tab === 'collections'} aria-controls="panel-dash" onClick={() => selectTab('collections')}>Collections</button>
          </div>
          <div role="tabpanel" id="panel-dash" aria-labelledby={`tab-${tab}`}>
            {tab === 'overview'
              ? <OverviewTab overview={overview} />
              : <CollectionsTab collections={collections} overdue={overdue} recordedUntil={recordedUntil} />}
          </div>
        </>
      )}
    </div>
  )
}

function Tile({ label, value, icon }: { label: string; value: number; icon: IconName }) {
  const shown = useCountUp(value)
  return (
    <div className="tile">
      <Icon name={icon} size={20} className="tile-icon" />
      <span className="tile-value">{shown}</span>
      <span className="tile-label">{label}</span>
    </div>
  )
}

function OverviewTab({ overview: o }: { overview: Overview }) {
  const tiles: { label: string; value: number; icon: IconName }[] = [
    { label: 'Members', value: o.members_lm + o.members_am, icon: 'users' },
    { label: 'Life members', value: o.members_lm, icon: 'badge-check' },
    { label: 'Tenants', value: o.members_am, icon: 'key-round' },
    { label: 'Doors', value: o.doors_total, icon: 'house' },
  ]
  return (
    <>
      <div className="tiles">
        {tiles.map((t) => <Tile key={t.label} {...t} />)}
      </div>
      <DonutChart
        title="Membership"
        slices={[
          { label: 'Life members', value: o.members_lm, tone: 'accent' },
          { label: 'Tenants', value: o.members_am, tone: 'good' },
        ]}
      />
      <DonutChart
        title="Door status"
        slices={[
          { label: 'Occupied', value: o.doors_occupied, tone: 'good' },
          { label: 'Vacant', value: o.doors_vacant, tone: 'muted' },
          { label: 'Unknown', value: o.doors_unknown, tone: 'accent' },
          { label: 'Disputed', value: o.doors_disputed, tone: 'bad' },
        ]}
      />
    </>
  )
}
