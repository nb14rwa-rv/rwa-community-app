import { test } from 'node:test'
import assert from 'node:assert/strict'
import { toPost } from '../../../supabase/functions/instagram-sync/map.ts'

const base = { id: '1', media_type: 'IMAGE', permalink: 'https://www.instagram.com/p/a/', timestamp: '2026-12-22T10:00:00+0000', media_url: 'https://cdn/a.jpg' }

test('an image becomes one item; no caption is null; the time is normalised', () => {
  assert.deepEqual(toPost(base), {
    id: '1', media_type: 'IMAGE', caption: null, permalink: base.permalink, posted_at: '2026-12-22T10:00:00.000Z',
    items: [{ type: 'IMAGE', url: 'https://cdn/a.jpg', poster: null }],
  })
})

test('a video without a file keeps its cover', () => {
  const p = toPost({ ...base, media_type: 'VIDEO', media_url: undefined, thumbnail_url: 'https://cdn/c.jpg', caption: 'hi' })
  assert.deepEqual(p?.items, [{ type: 'VIDEO', url: null, poster: 'https://cdn/c.jpg' }])
  assert.equal(p?.caption, 'hi')
})

test('an album has one item per child, in order, and falls back to the parent without children', () => {
  const album = { ...base, media_type: 'CAROUSEL_ALBUM' }
  const p = toPost({ ...album, children: { data: [{ media_type: 'IMAGE', media_url: 'u1' }, { media_type: 'VIDEO', media_url: 'u2', thumbnail_url: 't2' }] } })
  assert.deepEqual(p?.items, [{ type: 'IMAGE', url: 'u1', poster: null }, { type: 'VIDEO', url: 'u2', poster: 't2' }])
  assert.deepEqual(toPost(album)?.items, [{ type: 'IMAGE', url: 'https://cdn/a.jpg', poster: null }])
})

test('a post without an id, link or time, or of an unknown type, is skipped', () => {
  for (const key of ['id', 'permalink', 'timestamp', 'media_type']) assert.equal(toPost({ ...base, [key]: undefined }), null)
  assert.equal(toPost({ ...base, timestamp: 'soon' }), null)
  assert.equal(toPost(null), null)
})
