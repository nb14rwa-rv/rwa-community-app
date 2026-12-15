import { Icon } from '../components/Icon'
import { callHref, directionsHref, displayPhone, whatsappHref, type Service } from '../lib/services'

/** One category: a heading and a sideways-scrolling row of business cards ending in an "add yours" card. */
export default function BusinessRow({ category, label, items, isAdmin, showAdd, onAdd, onHide, onEdit, onRemove }: {
  category: string; label: string; items: Service[]; isAdmin: boolean; showAdd: boolean
  onAdd: (category: string) => void; onHide: (s: Service, hidden: boolean) => void
  onEdit: (s: Service) => void; onRemove: (s: Service) => void
}) {
  return (
    <section className="biz-row" id={`cat-${category}`} aria-labelledby={`cat-h-${category}`}>
      <h3 id={`cat-h-${category}`}>{label} <span className="muted">{items.length > 0 ? `(${items.length})` : ''}</span></h3>
      <ul className="biz-scroll" role="list" tabIndex={0} aria-label={`${label} businesses, scroll sideways`}>
        {items.map((s) => {
          const call = callHref(s.contact_phone)
          const wa = whatsappHref(s.contact_phone)
          const dir = directionsHref(s)
          return (
            <li key={s.id} className="biz-card surface">
              <div className="service-head">
                <strong>{s.business_name}</strong>
                {s.status === 'pending' && <span className="tag">Waiting for approval</span>}
                {s.status === 'rejected' && <span className="tag">Rejected</span>}
                {s.hidden && <span className="tag">Hidden</span>}
              </div>
              {s.description && <p>{s.description}</p>}
              {s.address && <p className="muted"><Icon name="map-pin" size={14} /> {s.address}</p>}
              {s.house_no
                ? <p className="muted"><Icon name="house" size={14} /> Door {s.house_no}{s.owner_name ? `, ${s.owner_name}` : ''}</p>
                : isAdmin && <p className="muted">Door not set</p>}
              <div className="biz-actions">
                {call && <a className="btn-icon press" href={call}><Icon name="phone" size={18} />Call {displayPhone(s.contact_phone)}</a>}
                {wa && <a className="secondary press" href={wa} target="_blank" rel="noopener noreferrer"><Icon name="message-circle" size={18} /> WhatsApp</a>}
                {dir && <a className="secondary press" href={dir} target="_blank" rel="noopener noreferrer"><Icon name="map-pin" size={18} /> Directions</a>}
                {s.website && <a className="secondary press" href={s.website} target="_blank" rel="noopener noreferrer"><Icon name="external-link" size={18} /> Website</a>}
                {isAdmin && <button className="secondary press" onClick={() => onHide(s, !s.hidden)}>{s.hidden ? 'Unhide' : 'Hide'}</button>}
                {isAdmin && <button className="secondary press" onClick={() => onEdit(s)}>Edit</button>}
                {isAdmin && <button className="secondary press" onClick={() => onRemove(s)}>Remove</button>}
              </div>
            </li>
          )
        })}
        {showAdd && (
          <li className="biz-card biz-add">
            <button className="press" onClick={() => onAdd(category)} aria-label={`Add a ${label} business`}>
              <span className="biz-plus" aria-hidden="true">+</span>
              <span>{items.length === 0 ? `Be the first in ${label}` : 'Add yours'}</span>
            </button>
          </li>
        )}
      </ul>
    </section>
  )
}
