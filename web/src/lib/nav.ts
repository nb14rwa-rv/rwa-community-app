import type { IconName } from '../components/iconData.ts'

export type NavItem = { to: string; label: string; icon: IconName; end?: boolean; match?: string[] }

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
