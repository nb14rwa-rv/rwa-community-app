import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Icon } from './Icon.tsx'
import { isActive, badgeText, type NavItem } from '../lib/nav.ts'
import { isTextField, keyboardOpen } from '../lib/keyboard.ts'
import './tabbar.css'
import './claimsalert.css'

// True while a text field is focused and the on-screen keyboard has shrunk the visual viewport.
// Always false when visualViewport is unavailable, so the bar stays visible.
function useKeyboardOpen(): boolean {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    const update = () => {
      const el = document.activeElement as HTMLElement | null
      setOpen(keyboardOpen({
        focusedIsField: isTextField(el),
        vvHeight: vv.height,
        innerHeight: window.innerHeight,
        vvScale: vv.scale,
      }))
    }
    update()
    vv.addEventListener('resize', update)
    document.addEventListener('focusin', update)
    document.addEventListener('focusout', update)
    return () => {
      vv.removeEventListener('resize', update)
      document.removeEventListener('focusin', update)
      document.removeEventListener('focusout', update)
    }
  }, [])
  return open
}

export default function TabBar({ items }: { items: NavItem[] }) {
  const { pathname } = useLocation()
  const keyboardOpen = useKeyboardOpen()
  if (items.length === 0) return null

  const active = items.findIndex((item) => isActive(item, pathname))
  const style = {
    '--tab-index': Math.max(active, 0),
    '--tab-count': items.length,
  } as React.CSSProperties

  return (
    <nav
      aria-label="Main"
      className={`tabbar glass${keyboardOpen ? ' tabbar-hidden' : ''}`}
      style={style}
    >
      {active >= 0 && <span className="tabbar-indicator" aria-hidden="true" />}
      {items.map((item, i) => (
        <Link
          key={item.to}
          to={item.to}
          className={`tabbar-item${i === active ? ' is-active' : ''}`}
          aria-current={i === active ? 'page' : undefined}
        >
          <span className="tabbar-icon">
            <Icon name={item.icon} size={22} className={i === active ? 'icon-lift icon-draw is-active' : 'icon-lift'} />
            {badgeText(item.badge ?? 0) && (
              <b className="nav-badge tabbar-badge" aria-label={`${item.badge} waiting`}>{badgeText(item.badge ?? 0)}</b>
            )}
          </span>
          <span>{item.label}</span>
        </Link>
      ))}
    </nav>
  )
}
