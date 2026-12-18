import type { IconName } from '../components/iconData.ts'

export type NavItem = { to: string; label: string; icon: IconName; end?: boolean; match?: string[]; badge?: number }

export function navItems(o: { verified: boolean; isAdmin: boolean }): NavItem[] {
  const { verified, isAdmin } = o
  const items: NavItem[] = []
  // A resident's own door page (/door) belongs to Home; for an admin it belongs to Households.
  if (verified) items.push({ to: '/', label: 'Home', icon: 'house', end: true, match: isAdmin ? ['/'] : ['/', '/door'] })
  if (isAdmin) items.push({ to: '/households', label: 'Households', icon: 'users', match: ['/households', '/door'] })
  if (verified || isAdmin) items.push({ to: '/directory', label: 'Directory', icon: 'book-user' })
  if (verified || isAdmin) items.push({ to: '/rwa', label: 'RWA', icon: 'briefcase' })
  if (isAdmin) items.push({ to: '/dashboard', label: 'Dashboard', icon: 'layout-dashboard' })
  if (isAdmin) items.push({ to: '/admin', label: 'Admin', icon: 'shield-check' })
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
