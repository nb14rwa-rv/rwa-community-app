import test from 'node:test'
import assert from 'node:assert/strict'
import { removalWarning, requestTitle } from './householdRequests.ts'

test('requestTitle names the action and the person', () => {
  assert.equal(requestTitle({ kind: 'add', full_name: 'Asha Rao' }), 'Add Asha Rao')
  assert.equal(requestTitle({ kind: 'remove', full_name: 'Ravi K' }), 'Remove Ravi K')
})

test('removalWarning only speaks for removals of a head or a member', () => {
  assert.equal(removalWarning({ kind: 'add', is_head: true }), null)
  assert.equal(removalWarning({ kind: 'remove' }), null)
  assert.match(removalWarning({ kind: 'remove', is_head: true })!, /head of family/i)
  assert.match(removalWarning({ kind: 'remove', is_member: true })!, /membership/i)
  assert.match(removalWarning({ kind: 'remove', is_head: true, is_member: true })!, /ends their membership/)
})
