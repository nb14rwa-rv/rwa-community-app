import { Icon } from '../components/Icon'
import { WhatsAppIcon } from '../components/WhatsAppIcon'
import { businessInitial, callHref, directionsHref, displayPhone, whatsappHref, type Service } from '../lib/services'

/** One category: a heading and a sideways-scrolling row of business cards ending in an "add yours" card. */
export default function BusinessRow({ category, label, items, isAdmin, showAdd, alt, onAdd, onHide, onEdit, onRemove }: {
  category: string; label: string; items: Service[]; isAdmin: boolean; showAdd: boolean; alt: boolean
  onAdd: (category: string) => void; onHide: (s: Service, hidden: boolean) => void
  onEdit: (s: Service) => void; onRemove: (s: Service) => void
}) {
  return (
    <section className={alt ? 'biz-row alt' : 'biz-row'} id={`cat-${category}`} aria-labelledby={`cat-h-${category}`}>
      <h3 id={`cat-h-${category}`}>{label} <span className="muted">{items.length > 0 ? `(${items.length})` : ''}</span></h3>
      <ul className="biz-scroll" role="list" tabIndex={0} aria-label={`${label} businesses, scroll sideways`}>
        {items.map((s) => {
          const call = callHref(s.contact_phone)
          const wa = whatsappHref(s.contact_phone)
          const dir = directionsHref(s)
          return (
            <li key={s.id} className="biz-card surface">
              <div className="biz-head">
                <span className="biz-initial" aria-hidden="true">{businessInitial(s.business_name)}</span>
                <div className="biz-title">
                  {s.website
                    ? <a className="biz-name-link" href={s.website} target="_blank" rel="noopener noreferrer" aria-label={`${s.business_name}, opens website`}><strong>{s.business_name}</strong><Icon name="external-link" size={14} /></a>
                    : <strong>{s.business_name}</strong>}
                  <span className="biz-tags">
                    {s.house_no && <span className="tag biz-neighbour">Neighbour · Door {s.house_no}</span>}
                    {s.status === 'pending' && <span className="tag">Waiting for approval</span>}
                    {s.status === 'rejected' && <span className="tag">Rejected</span>}
                    {s.hidden && <span className="tag">Hidden</span>}
                    {isAdmin && !s.house_no && <span className="tag">Door not set</span>}
                  </span>
                </div>
              </div>
              {s.description && <p className="biz-desc">{s.description}</p>}
              {(call || wa || dir) && (
                <div className="biz-actions">
                  {call && <a className="dir-act biz-call" href={call} aria-label={`Call ${s.business_name}, ${displayPhone(s.contact_phone)}`}><Icon name="phone" size={16} />{displayPhone(s.contact_phone)}</a>}
                  {wa && <a className="dir-act biz-icon" href={wa} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp ${s.business_name}`} title="WhatsApp"><WhatsAppIcon size={22} /></a>}
                  {dir && <a className="dir-act biz-icon" href={dir} target="_blank" rel="noopener noreferrer" aria-label={`Directions to ${s.business_name}`} title="Directions"><Icon name="map-pin" size={22} /></a>}
                </div>
              )}
              {isAdmin && (
                <div className="biz-actions biz-admin">
                  <button className="secondary press" onClick={() => onHide(s, !s.hidden)}>{s.hidden ? 'Unhide' : 'Hide'}</button>
                  <button className="secondary press" onClick={() => onEdit(s)}>Edit</button>
                  <button className="secondary press" onClick={() => onRemove(s)}>Remove</button>
                </div>
              )}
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
