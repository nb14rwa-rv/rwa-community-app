import { formatRupees, percent } from './dashboard.ts'

/** Mirrors the columns of road_subscription(). 'none' is the single "No road on file" row. */
export type RoadRow = {
  road_kind: 'main' | 'cross' | 'none'
  road: string
  doors: number
  doors_paid: number
  doors_unpaid: number
  collected: number
  due: number
}

/** Mirrors the columns of road_doors(). */
export type RoadDoor = { house_no: string; paid: boolean; due: number }

export type RoadGroups = { main: RoadRow[]; cross: RoadRow[]; none: RoadRow | null }

/**
 * Splits the rows by kind and puts the roads with the most unpaid doors first, ties by name with numbers compared as
 * numbers ("2nd main" before "10th main"). There is deliberately no grand-total helper: a door on both a main and a
 * cross road is in two rows, so adding rows up would count it twice.
 */
export function groupRoads(rows: RoadRow[]): RoadGroups {
  const byUnpaid = (a: RoadRow, b: RoadRow) =>
    b.doors_unpaid - a.doors_unpaid || a.road.localeCompare(b.road, 'en', { numeric: true })
  return {
    main: rows.filter((r) => r.road_kind === 'main').sort(byUnpaid),
    cross: rows.filter((r) => r.road_kind === 'cross').sort(byUnpaid),
    none: rows.find((r) => r.road_kind === 'none') ?? null,
  }
}

export function percentPaid(row: Pick<RoadRow, 'doors' | 'doors_paid'>): number {
  return percent(row.doors_paid, row.doors)
}

export function roadSummary(row: RoadRow): string {
  return `${row.road}: ${row.doors_paid} of ${row.doors} doors paid, ${formatRupees(row.collected)} collected, ${formatRupees(row.due)} due`
}
