import { useState, type ReactNode } from 'react'
import { Icon } from './Icon'
import type { IconName } from './iconData.ts'

/** A collapsible admin section. Open by default when asked to, or once it has something waiting; a tap on the title overrides that. */
export default function AdminSection({ icon, title, count, defaultOpen, children }: {
  icon: IconName; title: string; count?: number; defaultOpen?: boolean; children: ReactNode
}) {
  const [chosen, setChosen] = useState<boolean | null>(null)
  const open = chosen ?? defaultOpen ?? (count ?? 0) > 0
  return (
    <details className="admin-sec" open={open}
      onToggle={(e) => { const o = (e.currentTarget as HTMLDetailsElement).open; if (o !== open) setChosen(o) }}>
      <summary>
        <Icon name={icon} size={20} />
        <span>{title}</span>
        {count !== undefined && <span className={`count-badge${count === 0 ? ' zero' : ''}`} aria-label={`${count} waiting`}>{count}</span>}
        <Icon name="chevron-right" size={18} className="chev" />
      </summary>
      <div className="admin-body">{children}</div>
    </details>
  )
}
