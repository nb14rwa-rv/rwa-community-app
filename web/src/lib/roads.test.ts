import { test } from 'node:test'
import assert from 'node:assert/strict'
import { groupRoads, percentPaid, roadSummary } from './roads.ts'
import type { RoadRow } from './roads.ts'

function row(over: Partial<RoadRow>): RoadRow {
  return { road_kind: 'main', road: '1st main', doors: 10, doors_paid: 5, doors_unpaid: 5, collected: 5000, due: 5000, ...over }
}

test('groupRoads splits by kind and puts the road with most unpaid doors first', () => {
  const g = groupRoads([
    row({ road: '7th main', doors_unpaid: 2 }),
    row({ road: '2nd main', doors_unpaid: 9 }),
    row({ road: '10th main', doors_unpaid: 9 }),
    row({ road_kind: 'cross', road: '3rd cross', doors_unpaid: 4 }),
  ])
  assert.deepEqual(g.main.map((r) => r.road), ['2nd main', '10th main', '7th main'])
  assert.deepEqual(g.cross.map((r) => r.road), ['3rd cross'])
  assert.equal(g.none, null)
})

test('groupRoads keeps the no-road row apart', () => {
  const g = groupRoads([row({ road_kind: 'none', road: 'No road on file', doors: 192 }), row({})])
  assert.equal(g.none?.doors, 192)
  assert.equal(g.main.length, 1)
  assert.equal(g.cross.length, 0)
})

test('groupRoads on an empty list gives empty groups', () => {
  assert.deepEqual(groupRoads([]), { main: [], cross: [], none: null })
})

test('percentPaid is a whole percent and 0 for no doors', () => {
  assert.equal(percentPaid({ doors: 20, doors_paid: 12 }), 60)
  assert.equal(percentPaid({ doors: 0, doors_paid: 0 }), 0)
  assert.equal(percentPaid({ doors: 5, doors_paid: 5 }), 100)
  assert.equal(percentPaid({ doors: 3, doors_paid: 1 }), 33)
})

test('roadSummary reads as one sentence with rupees', () => {
  assert.equal(
    roadSummary(row({ road: '7th main', doors: 20, doors_paid: 12, doors_unpaid: 8, collected: 12000, due: 8000 })),
    '7th main: 12 of 20 doors paid, Rs 12,000 collected, Rs 8,000 due',
  )
})
