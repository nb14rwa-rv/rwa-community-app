import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useHouseholds } from '../lib/useHouseholds'
import { roadsLine, searchCards } from '../lib/households'

export default function Households() {
  const { cards, status, error, retry } = useHouseholds()
  const [query, setQuery] = useState('')
  const results = useMemo(() => searchCards(cards, query), [cards, query])

  // Keep the search bar directly under the sticky header, whatever height the header wraps to.
  useEffect(() => {
    const header = document.querySelector('header')
    if (!header) return
    const set = () => document.documentElement.style.setProperty('--header-h', `${header.offsetHeight}px`)
    set()
    const ro = new ResizeObserver(set)
    ro.observe(header)
    return () => ro.disconnect()
  }, [])

  return (
    <div className="households">
      <div className="search-bar">
        <input
          type="search"
          inputMode="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search name, door or phone…"
          aria-label="Search households by name, door number or phone"
          autoComplete="off"
        />
      </div>

      {status === 'loading' && (
        <div className="card-grid" aria-busy="true" aria-label="Loading households">
          {Array.from({ length: 8 }, (_, i) => <div key={i} className="house-card skeleton" aria-hidden="true" />)}
        </div>
      )}

      {status === 'error' && (
        <div className="card" role="alert">
          {typeof navigator !== 'undefined' && !navigator.onLine
            ? <p>Needs a connection to load the list.</p>
            : <p className="error">{error}</p>}
          <button onClick={retry}>Retry</button>
        </div>
      )}

      {status === 'ready' && results.length === 0 && (
        <p className="muted">
          {query.trim() === '' ? 'No households yet' : 'No match. Door numbers look like 91 or 13/1A.'}
        </p>
      )}

      {status === 'ready' && results.length > 0 && (
        <ul className="card-grid plain">
          {results.map((c) => {
            const roads = roadsLine(c)
            return (
              <li key={c.house_no}>
                <Link className="house-card" to={`/door?no=${encodeURIComponent(c.house_no)}`}>
                  <span className="house-line">
                    <strong>{c.house_no}</strong>
                    {c.head_name && <span className="house-head">{c.head_name}</span>}
                  </span>
                  {roads && <span className="muted house-roads">{roads}</span>}
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
