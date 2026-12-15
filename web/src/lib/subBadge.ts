import type { IconName } from '../components/iconData.ts'
import type { Card } from './households.ts'

export type SubBadge = { tone: Card['sub_status']; icon: IconName | null; label: string }

const BADGES: Record<Card['sub_status'], SubBadge> = {
  paid: { tone: 'paid', icon: 'check', label: 'Subscription paid' },
  unpaid: { tone: 'unpaid', icon: 'x', label: 'Subscription not paid yet' },
  none: { tone: 'none', icon: null, label: 'No subscription due' },
}

/** What to show for a door's subscription status. Anything unrecognised is neutral, never green. */
export function subBadge(status: Card['sub_status']): SubBadge {
  return BADGES[status] ?? BADGES.none
}

/** Accessible name for the door tile: the door, plus the subscription status when there is one to report. */
export function doorLabel(houseNo: string, status: Card['sub_status']): string {
  const b = subBadge(status)
  return b.tone === 'none' ? `Door ${houseNo}` : `Door ${houseNo}, ${b.label.charAt(0).toLowerCase()}${b.label.slice(1)}`
}
