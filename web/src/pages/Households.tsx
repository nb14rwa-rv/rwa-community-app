import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { useHouseholds } from '../lib/useHouseholds'
import { roadsLine, searchCards } from '../lib/households'
import { Icon } from '../components/Icon'
import StateMessage from '../components/StateMessage'

export default function Households() {
  const { cards, status, error, retry } = useHouseholds()
  const [query, setQuery] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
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
        <Icon name="search" size={20} className="search-icon" />
        <input
          ref={inputRef}
          type="search"
          inputMode="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search name, door or phone…"
          aria-label="Search households by name, door number or phone"
          autoComplete="off"
        />
        <button
          type="button"
          className={query ? 'search-clear show' : 'search-clear'}
          aria-label="Clear search"
          tabIndex={query ? 0 : -1}
          disabled={!query}
          aria-hidden={query ? undefined : true}
          onClick={() => { setQuery(''); inputRef.current?.focus() }}
        >
          <Icon name="x" size={18} />
        </button>
      </div>

      {status === 'loading' && (
        <div className="card-grid" aria-busy="true" aria-label="Loading households">
          {Array.from({ length: 8 }, (_, i) => <div key={i} className="house-card surface skeleton" aria-hidden="true" />)}
        </div>
      )}

      {status === 'error' && (
        typeof navigator !== 'undefined' && !navigator.onLine
          ? <StateMessage kind="offline" message="Needs a connection to load the list." onRetry={retry} />
          : <StateMessage kind="error" message={error ?? 'Could not load the list.'} onRetry={retry} />
      )}

      {status === 'ready' && results.length === 0 && (
        query.trim() === ''
          ? <StateMessage kind="empty" message="No households yet" />
          : <StateMessage kind="nomatch" message="No match. Door numbers look like 91 or 13/1A." />
      )}

      {status === 'ready' && results.length > 0 && (
        <ul className="card-grid">
          {results.map((c, i) => {
            const roads = roadsLine(c)
            return (
              <li key={c.house_no}>
                <Link
                  className={i < 12 ? 'house-card surface press nudge-parent rise' : 'house-card surface press nudge-parent'}
                  style={i < 12 ? ({ '--i': i } as CSSProperties) : undefined}
                  to={`/door?no=${encodeURIComponent(c.house_no)}`}
                >
                  <span className="door-tile" aria-label={`Door ${c.house_no}`}>
                    <strong className="house-no" data-long={c.house_no.length > 5 ? '' : undefined}>{c.house_no}</strong>
                  </span>
                  <span className="house-main">
                    {c.head_name
                      ? <span className="house-head"><Icon name="user" size={16} />{c.head_name}</span>
                      : <span className="house-head muted">No name listed</span>}
                    {roads && <span className="muted house-roads"><Icon name="map-pin" size={16} />{roads}</span>}
                  </span>
                  <Icon name="chevron-right" size={20} className="icon-nudge house-chevron" />
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
