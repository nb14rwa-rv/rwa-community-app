import type { CSSProperties } from 'react'
import { useSearchParams } from 'react-router-dom'
import RwaBearers from './RwaBearers'
import RwaFeed from './RwaFeed'
import RwaDocuments from './RwaDocuments'
import RwaFunds from './RwaFunds'
import { rwaSection, type RwaSection } from '../lib/rwa'
import './rwa.css'

const SECTIONS: { id: RwaSection; label: string }[] = [
  { id: 'updates', label: 'Updates' },
  { id: 'committee', label: 'Committee' },
  { id: 'documents', label: 'Documents' },
  { id: 'funds', label: 'Funds' },
]

/** What the association publishes. Everyone signed in and verified reads it; only admins edit. */
export default function RwaPage({ isAdmin }: { isAdmin: boolean }) {
  const [params, setParams] = useSearchParams()
  const section = rwaSection(params.get('tab'))
  const select = (id: RwaSection) => {
    const next = new URLSearchParams(params)
    next.delete('fund')
    next.delete('view')
    if (id === 'updates') next.delete('tab')
    else next.set('tab', id)
    setParams(next, { replace: true })
  }
  return (
    <>
      <div className="seg seg-4 glass" role="tablist" style={{ '--seg-i': SECTIONS.findIndex((s) => s.id === section) } as CSSProperties}>
        <span className="seg-indicator" aria-hidden="true" />
        {SECTIONS.map((s) => (
          <button key={s.id} role="tab" className="seg-tab" id={`rwa-tab-${s.id}`} aria-selected={section === s.id}
            aria-controls="rwa-panel" onClick={() => select(s.id)}>{s.label}</button>
        ))}
      </div>
      <div role="tabpanel" id="rwa-panel" aria-labelledby={`rwa-tab-${section}`}>
        {section === 'updates' && <RwaFeed isAdmin={isAdmin} />}
        {section === 'committee' && <RwaBearers isAdmin={isAdmin} />}
        {section === 'documents' && <RwaDocuments isAdmin={isAdmin} />}
        {section === 'funds' && <RwaFunds isAdmin={isAdmin} />}
      </div>
    </>
  )
}
