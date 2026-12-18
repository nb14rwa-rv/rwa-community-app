import type { IconName } from '../components/iconData.ts'

export type NavItem = { to: string; label: string; icon: IconName; end?: boolean; match?: string[]; badge?: number }

export function navItems(o: { verified: boolean; isAdmin: boolean }): NavItem[] {
  const { verified, isAdmin } = o
  // An admin gets Dashboard, RWA, Directory, Admin. Their own dues live on a card on the Dashboard (/home), not a tab.
  if (isAdmin) {
    return [
      { to: '/dashboard', label: 'Dashboard', icon: 'layout-dashboard' },
      { to: '/rwa', label: 'RWA', icon: 'briefcase' },
      // An admin opens any door from the Directory, so /door belongs to it.
      { to: '/directory', label: 'Directory', icon: 'book-user', match: ['/directory', '/door'] },
      { to: '/admin', label: 'Admin', icon: 'shield-check' },
    ]
  }
  const items: NavItem[] = []
  // A resident's own door page (/door) belongs to Home.
  if (verified) items.push({ to: '/', label: 'Home', icon: 'house', end: true, match: ['/', '/door'] })
  if (verified) items.push({ to: '/directory', label: 'Directory', icon: 'book-user' })
  if (verified) items.push({ to: '/rwa', label: 'RWA', icon: 'briefcase' })
  return items
}

export function isActive(item: NavItem, pathname: string): boolean {
  if (item.match) return item.match.includes(pathname)
  return item.end ? pathname === item.to : pathname === item.to || pathname.startsWith(item.to + '/')
}

/** The count shown on a nav item: nothing for zero, the number up to 9, then 9+. */
export function badgeText(n: number): string | null {
  if (n <= 0) return null
  return n > 9 ? '9+' : String(n)
}

/** A copy of the items with a count on the one at `to`; zero adds nothing. */
export function withBadge(items: NavItem[], to: string, n: number): NavItem[] {
  if (n <= 0) return items
  return items.map((i) => (i.to === to ? { ...i, badge: n } : i))
}
