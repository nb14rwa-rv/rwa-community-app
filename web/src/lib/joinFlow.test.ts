import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isLinked, joinStep, showInviteFailedBanner } from './joinFlow.ts'

test('isLinked: any verified house or admin counts as linked', () => {
  assert.equal(isLinked([], false), false)
  assert.equal(isLinked(null, false), false)
  assert.equal(isLinked(undefined, false), false)
  assert.equal(isLinked(['91A'], false), true)
  assert.equal(isLinked([], true), true)
})

test('joinStep: signed out with a token previews; without one asks to reopen the link', () => {
  assert.equal(joinStep({ signedIn: false, linked: false, hasToken: true }), 'preview')
  assert.equal(joinStep({ signedIn: false, linked: false, hasToken: false }), 'no-token')
})

test('joinStep: signed in but unlinked still previews the invite (it can be used)', () => {
  assert.equal(joinStep({ signedIn: true, linked: false, hasToken: true }), 'preview')
  assert.equal(joinStep({ signedIn: true, linked: false, hasToken: false }), 'no-token')
})

test('joinStep: linked users and admins are told they are already signed in', () => {
  assert.equal(joinStep({ signedIn: true, linked: true, hasToken: true }), 'already-signed-in')
  assert.equal(joinStep({ signedIn: true, linked: true, hasToken: false }), 'already-signed-in')
})

test('showInviteFailedBanner: only for a failed invite on an already-linked account or admin', () => {
  assert.equal(showInviteFailedBanner({ inviteFailed: true, houses: ['91A'], isAdmin: false }), true)
  assert.equal(showInviteFailedBanner({ inviteFailed: true, houses: [], isAdmin: true }), true)
  // unlinked: NeedsInvite shows its own message instead
  assert.equal(showInviteFailedBanner({ inviteFailed: true, houses: [], isAdmin: false }), false)
  assert.equal(showInviteFailedBanner({ inviteFailed: false, houses: ['91A'], isAdmin: true }), false)
})
