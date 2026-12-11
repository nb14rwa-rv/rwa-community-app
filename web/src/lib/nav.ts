import type { IconName } from '../components/iconData.ts'

export type NavItem = { to: string; label: string; icon: IconName; end?: boolean; match?: string[] }

export function navItems(o: { verified: boolean; isAdmin: boolean }): NavItem[] {
  const { verified, isAdmin } = o
  const items: NavItem[] = []
  if (verified || isAdmin) items.push({ to: '/', label: 'Households', icon: 'house', end: true, match: ['/', '/door'] })
  if (verified) items.push({ to: '/me', label: 'My household', icon: 'user-round' })
  if (verified || isAdmin) items.push({ to: '/directory', label: 'Directory', icon: 'book-user' })
  if (isAdmin) items.push({ to: '/dashboard', label: 'Dashboard', icon: 'layout-dashboard' })
  if (isAdmin) items.push({ to: '/admin', label: 'Admin', icon: 'shield-check' })
  return items
}

export function isActive(item: NavItem, pathname: string): boolean {
  if (item.match) return item.match.includes(pathname)
  return item.end ? pathname === item.to : pathname === item.to || pathname.startsWith(item.to + '/')
}
