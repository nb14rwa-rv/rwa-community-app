// One real call to Instagram, to see what the API actually returns before the feed is built.
// Usage: set INSTAGRAM_TOKEN in this shell only, then `node scripts/check-instagram.mjs`.
// Prints which fields came back, never the token, a URL or a caption.
const BASE = 'https://graph.facebook.com/v27.0' // Unified Login; graph.instagram.com is for the retired setup
const token = process.env.INSTAGRAM_TOKEN?.trim()

if (!token) {
  console.error('INSTAGRAM_TOKEN is not set.')
  process.exit(1)
}

const scrub = (s) => String(s).replaceAll(token, '<token>')

async function get(path, fields, extra = {}) {
  const url = `${BASE}${path}?${new URLSearchParams({ ...extra, fields, access_token: token })}`
  const res = await fetch(url)
  const body = await res.json().catch(() => ({}))
  console.log(`\nGET ${path} -> HTTP ${res.status}`)
  if (body.error) {
    const { type, code, error_subcode: sub, message } = body.error
    console.log(scrub(`  error: ${type} code ${code}${sub ? `/${sub}` : ''}: ${message}`))
  }
  return res.ok ? body : null
}

const present = (m, keys) => keys.map((k) => `${k}:${m[k] ? 'yes' : 'NO'}`).join(' ')

try {
  // With this token /me is the system user, so the Instagram account's id is looked up first.
  const assigned = await get('/me/assigned_instagram_accounts', 'id,username')
  const igId = assigned?.data?.[0]?.id
  if (assigned) console.log(`  accounts assigned: ${assigned.data?.length ?? 0}`)
  if (!igId) throw new Error('No Instagram account is assigned to this token.')

  const me = await get(`/${igId}`, 'username,name,profile_picture_url')
  if (me) console.log('  ' + present(me, ['username', 'name', 'profile_picture_url']))

  const media = await get(
    `/${igId}/media`,
    'id,media_type,media_url,thumbnail_url,permalink,timestamp,caption,children{media_type,media_url,thumbnail_url}',
    { limit: '20' },
  )
  if (media) {
    const posts = media.data ?? []
    console.log(`  posts returned: ${posts.length}`)
    for (const [i, p] of posts.entries()) {
      console.log(`  ${i + 1}. ${p.media_type}  ${present(p, ['media_url', 'thumbnail_url', 'permalink', 'timestamp', 'caption'])}`)
      for (const c of p.children?.data ?? []) console.log(`       child ${c.media_type}  ${present(c, ['media_url', 'thumbnail_url'])}`)
    }
  }
  if (!me || !media) process.exitCode = 1
} catch (e) {
  console.error(scrub(`Request failed: ${e.cause?.code ?? e.message}`))
  process.exitCode = 1
}
