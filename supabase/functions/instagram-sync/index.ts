// instagram-sync: copies the captions and links of the association's latest Instagram posts into the database.
// The RWA feed calls it when it opens. Deploy with --no-verify-jwt: the once-per-15-minutes claim is the protection,
// and the reply carries no data. Secret INSTAGRAM_TOKEN is a never-expiring system-user token (Unified Login).
//   POST  -> { ran: boolean, ok: boolean }
import { createClient } from 'jsr:@supabase/supabase-js@2'
import { toPost, type Post } from './map.ts'

const ALLOWED_ORIGINS = ['https://nb14-rwa.pages.dev', 'http://localhost:5173']
const GRAPH = 'https://graph.facebook.com/v27.0'

function cors(req: Request): Record<string, string> {
  const o = req.headers.get('origin') ?? ''
  return {
    'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(o) ? o : ALLOWED_ORIGINS[0],
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  }
}

function json(req: Request, body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors(req), 'Content-Type': 'application/json' } })
}

// Errors carry Meta's code and message only, never the request URL (it holds the token).
async function graph(path: string, params: Record<string, string>, token: string) {
  const url = `${GRAPH}${path}?${new URLSearchParams({ ...params, access_token: token })}`
  const r = await fetch(url, { signal: AbortSignal.timeout(20_000) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok || j.error) throw new Error(`${j.error?.code ?? r.status}: ${j.error?.message ?? 'no details'}`)
  return j
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) })
  if (req.method !== 'POST') return json(req, { error: 'Method not allowed.' }, 405)

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const claim = await db.rpc('instagram_claim_sync')
  if (claim.error) return json(req, { ran: false, ok: false }, 500)
  if (claim.data !== true) return json(req, { ran: false, ok: true })

  const token = Deno.env.get('INSTAGRAM_TOKEN') ?? ''
  try {
    if (!token) throw new Error('INSTAGRAM_TOKEN is not set.')
    const assigned = await graph('/me/assigned_instagram_accounts', { fields: 'id' }, token)
    const id = assigned.data?.[0]?.id
    if (!id) throw new Error('No Instagram account is assigned to this token.')
    const account = await graph(`/${id}`, { fields: 'username,name,profile_picture_url' }, token)
    const media = await graph(`/${id}/media`, {
      fields: 'id,media_type,media_url,thumbnail_url,permalink,timestamp,caption,children{media_type,media_url,thumbnail_url}',
      limit: '20',
    }, token)
    if (!Array.isArray(media.data)) throw new Error('Instagram sent no list of posts.')
    const posts = media.data.map(toPost).filter((p: Post | null): p is Post => p !== null)
    const saved = await db.rpc('instagram_save', {
      p_account: { username: account.username, name: account.username, avatar_url: account.profile_picture_url ?? null },
      p_posts: posts,
    })
    if (saved.error) throw new Error(saved.error.message)
    return json(req, { ran: true, ok: true })
  } catch (e) {
    const message = (e as Error).message
    const safe = token ? message.replaceAll(token, '<token>') : message
    console.error('instagram-sync', safe)
    await db.rpc('instagram_fail', { p_error: safe })
    return json(req, { ran: true, ok: false })
  }
})
