import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  compareDoors,
  filterByRoad,
  roadOptions,
  normaliseDoor,
  roadsLine,
  searchCards,
  type Card,
} from './households.ts'

function card(over: Partial<Card> & { house_no: string }): Card {
  return {
    main_road: null,
    cross_road: null,
    head_name: null,
    listed: true,
    names: [],
    phones: [],
    sub_status: 'none',
    ...over,
  }
}

const doors = (cards: Card[]) => cards.map((c) => c.house_no)

test('compareDoors sorts naturally', () => {
  const shuffled = ['91/1', '13', '227/228', '9', '13/1A', '91', '10']
  assert.deepEqual(shuffled.slice().sort(compareDoors), [
    '9',
    '10',
    '13',
    '13/1A',
    '91',
    '91/1',
    '227/228',
  ])
})

test('normaliseDoor ignores case, spaces and dash vs slash', () => {
  assert.equal(normaliseDoor('13 - 1A'), normaliseDoor('13/1a'))
  assert.equal(normaliseDoor('13 - 1A'), '13/1a')
})

test('door queries find 13/1A in any spelling', () => {
  const cards = [card({ house_no: '13/1A' }), card({ house_no: '14' })]
  for (const q of ['13 / 1a', '13-1A', '13/1a']) {
    assert.deepEqual(doors(searchCards(cards, q)), ['13/1A'], q)
  }
})

test('door prefix 91 finds 91 and 91/1 in natural order', () => {
  const cards = [
    card({ house_no: '91/1' }),
    card({ house_no: '9' }),
    card({ house_no: '91' }),
  ]
  assert.deepEqual(doors(searchCards(cards, '91')), ['91', '91/1'])
})

test('unlisted door found by number but absent from empty query', () => {
  const cards = [
    card({ house_no: '5', listed: false }),
    card({ house_no: '6' }),
  ]
  assert.deepEqual(doors(searchCards(cards, '5')), ['5'])
  assert.deepEqual(doors(searchCards(cards, '')), ['6'])
  assert.deepEqual(doors(searchCards(cards, '   ')), ['6'])
})

test('empty query returns listed cards in natural order', () => {
  const cards = [
    card({ house_no: '10' }),
    card({ house_no: '9' }),
    card({ house_no: '2', listed: false }),
  ]
  assert.deepEqual(doors(searchCards(cards, '')), ['9', '10'])
})

test('name tokens must match within a single name', () => {
  const a = card({ house_no: '1', names: ['Ramesh Kumar'] })
  const b = card({ house_no: '2', names: ['Ramesh', 'Kumar'] })
  assert.deepEqual(doors(searchCards([a, b], 'ram ku')), ['1'])
  assert.deepEqual(doors(searchCards([a, b], 'KUM')), ['1', '2'])
})

test('head_name is matched too', () => {
  const a = card({ house_no: '3', head_name: 'Sunita Rao', names: [] })
  assert.deepEqual(doors(searchCards([a], 'sun ra')), ['3'])
})

test('phone search needs at least 4 digits', () => {
  const a = card({ house_no: '1', phones: ['+91 98450 11122'] })
  assert.deepEqual(doors(searchCards([a], '9')), [])
  assert.deepEqual(doors(searchCards([a], '984')), [])
  assert.deepEqual(doors(searchCards([a], '9845')), ['1'])
  assert.deepEqual(doors(searchCards([a], '98450 1112')), ['1'])
})

test('roadsLine joins present roads, main first', () => {
  assert.equal(
    roadsLine(card({ house_no: '1', main_road: '4th Main', cross_road: '2nd A Cross' })),
    '4th Main · 2nd A Cross',
  )
  assert.equal(roadsLine(card({ house_no: '1', cross_road: '2nd A Cross' })), '2nd A Cross')
  assert.equal(roadsLine(card({ house_no: '1', main_road: '4th Main' })), '4th Main')
  assert.equal(roadsLine(card({ house_no: '1' })), '')
})

test('a card with no roads, head or names contributes no empty text', () => {
  const bare = card({ house_no: '7' })
  assert.deepEqual(doors(searchCards([bare], 'a')), [])
  assert.deepEqual(doors(searchCards([bare], '7')), ['7'])
})

test('matchDoor finds the canonical door from a loosely typed one', async () => {
  const { matchDoor } = await import('./households.ts')
  const doors = ['91A', '13/5C', '7']
  assert.equal(matchDoor('91 a', doors), '91A')
  assert.equal(matchDoor('13-5c', doors), '13/5C')
  assert.equal(matchDoor(' 7 ', doors), '7')
  assert.equal(matchDoor('92', doors), null)
  assert.equal(matchDoor('', doors), null)
})

test('matchDoor finds a two-plot door from either of its numbers, but not a flat', async () => {
  const { matchDoor } = await import('./households.ts')
  const doors = ['233/234', '235', '374/375', '62/1', '163/2', '2']
  assert.equal(matchDoor('233', doors), '233/234')
  assert.equal(matchDoor('234', doors), '233/234')
  assert.equal(matchDoor(' 375 ', doors), '374/375')
  assert.equal(matchDoor('374 & 375', doors), '374/375')
  assert.equal(matchDoor('235', doors), '235')
  assert.equal(matchDoor('62', doors), null)
  assert.equal(matchDoor('163', doors), null)
  assert.equal(matchDoor('1', doors), null)
})

test('a door of its own wins over a two-plot door with the same number', async () => {
  const { matchDoor } = await import('./households.ts')
  assert.equal(matchDoor('233', ['233/234', '233']), '233')
})

test('roadOptions lists distinct roads in natural order', () => {
  const cs = [
    card({ house_no: '1', main_road: '10th Main', cross_road: '2nd Cross' }),
    card({ house_no: '2', main_road: '9th Main', cross_road: '2nd Cross' }),
    card({ house_no: '3', main_road: '9th Main', cross_road: null }),
  ]
  assert.deepEqual(roadOptions(cs, 'main_road'), ['9th Main', '10th Main'])
  assert.deepEqual(roadOptions(cs, 'cross_road'), ['2nd Cross'])
})

test('filterByRoad combines main and cross, empty means all', () => {
  const cs = [
    card({ house_no: '1', main_road: 'A', cross_road: 'X' }),
    card({ house_no: '2', main_road: 'A', cross_road: 'Y' }),
    card({ house_no: '3', main_road: 'B', cross_road: 'X' }),
  ]
  assert.deepEqual(doors(filterByRoad(cs, { main: '', cross: '' })), ['1', '2', '3'])
  assert.deepEqual(doors(filterByRoad(cs, { main: 'A', cross: '' })), ['1', '2'])
  assert.deepEqual(doors(filterByRoad(cs, { main: '', cross: 'X' })), ['1', '3'])
  assert.deepEqual(doors(filterByRoad(cs, { main: 'A', cross: 'X' })), ['1'])
})
