// fund-documents: stores bills, vouchers, quotations and so on in the association's private Google Drive folder.
// Acts on Drive with a refresh token for nb14.rwa@gmail.com (scope drive.file: only files this app created).
// Every call is made AS THE SIGNED-IN ADMIN: the database functions check is_admin() and write the audit log.
// No service-role key is used. Residents never get a Drive link; files are opened through this function only.
//   POST multipart  (file, title, doc_type, event_id?, expense_batch_id?)  -> { id }
//   POST json       { action: 'delete', id }                              -> { ok: true }
//   GET  ?id=<fund_documents.id>                                           -> the file
import { createClient } from 'jsr:@supabase/supabase-js@2'

const ALLOWED_ORIGINS = ['https://nb14-rwa.pages.dev', 'http://localhost:5173']
const MAX_BYTES = 10 * 1024 * 1024
const TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp']

function cors(req: Request): Record<string, string> {
  const o = req.headers.get('origin') ?? ''
  return {
    'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(o) ? o : ALLOWED_ORIGINS[0],
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Vary': 'Origin',
  }
}

function json(req: Request, body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors(req), 'Content-Type': 'application/json' } })
}

let cached: { token: string; exp: number } | null = null
async function driveToken(): Promise<string> {
  if (cached && cached.exp > Date.now() + 60_000) return cached.token
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: Deno.env.get('GOOGLE_CLIENT_ID')!, client_secret: Deno.env.get('GOOGLE_CLIENT_SECRET')!,
      refresh_token: Deno.env.get('GOOGLE_REFRESH_TOKEN')!, grant_type: 'refresh_token',
    }),
  })
  const j = await r.json()
  if (!r.ok || !j.access_token) throw new Error('Drive sign-in failed (' + (j.error ?? r.status) + ')')
  cached = { token: j.access_token, exp: Date.now() + (j.expires_in ?? 3000) * 1000 }
  return cached.token
}

/** The first bytes must match the declared type: a renamed file is refused. */
function sniffOk(type: string, b: Uint8Array): boolean {
  const at = (i: number, s: string) => [...s].every((c, k) => b[i + k] === c.charCodeAt(0))
  if (type === 'application/pdf') return at(0, '%PDF')
  if (type === 'image/jpeg') return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff
  if (type === 'image/png') return b[0] === 0x89 && at(1, 'PNG')
  if (type === 'image/webp') return at(0, 'RIFF') && at(8, 'WEBP')
  return false
}

function cleanName(n: string): string {
  const s = n.replace(/[^\w.\- ]+/g, '_').trim().slice(0, 100)
  return s || 'document'
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) })
  const auth = req.headers.get('Authorization')
  if (!auth) return json(req, { error: 'Sign in first.' }, 401)

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: auth } },
  })
  const { data: admin, error: adminErr } = await db.rpc('is_admin')
  if (adminErr || admin !== true) return json(req, { error: 'Only admins can use documents.' }, 403)

  try {
    // ---------------------------------------------------------------- open
    if (req.method === 'GET') {
      const id = new URL(req.url).searchParams.get('id') ?? ''
      const { data: row, error } = await db.from('fund_documents').select('drive_file_id,file_name,mime_type').eq('id', id).maybeSingle()
      if (error || !row?.drive_file_id) return json(req, { error: 'Document not found.' }, 404)
      const t = await driveToken()
      const r = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(row.drive_file_id)}?alt=media`, {
        headers: { Authorization: 'Bearer ' + t },
      })
      if (!r.ok || !r.body) return json(req, { error: 'The file could not be read from Drive.' }, 502)
      return new Response(r.body, {
        headers: {
          ...cors(req),
          'Content-Type': row.mime_type ?? 'application/octet-stream',
          'Content-Disposition': `inline; filename="${cleanName(row.file_name ?? 'document')}"`,
          'Cache-Control': 'private, no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      })
    }
    if (req.method !== 'POST') return json(req, { error: 'Method not allowed.' }, 405)

    // ---------------------------------------------------------------- delete
    if ((req.headers.get('content-type') ?? '').includes('application/json')) {
      const body = await req.json()
      if (body?.action !== 'delete' || typeof body.id !== 'string') return json(req, { error: 'Bad request.' }, 400)
      const { data: fileId, error } = await db.rpc('remove_fund_file', { p_id: body.id })
      if (error) return json(req, { error: error.message }, 400)
      let warning: string | undefined
      try {
        const t = await driveToken()
        const r = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId as string)}`, {
          method: 'DELETE', headers: { Authorization: 'Bearer ' + t },
        })
        if (!r.ok && r.status !== 404) warning = 'The entry was removed but Drive refused to delete the file.'
      } catch { warning = 'The entry was removed but the file could not be deleted from Drive.' }
      return json(req, { ok: true, warning })
    }

    // ---------------------------------------------------------------- upload
    const form = await req.formData()
    const file = form.get('file')
    if (!(file instanceof File)) return json(req, { error: 'Choose a file.' }, 400)
    if (!TYPES.includes(file.type)) return json(req, { error: 'Upload a PDF, JPG, PNG or WebP file.' }, 400)
    if (file.size <= 0 || file.size > MAX_BYTES) return json(req, { error: 'A file can be 10 MB at most.' }, 400)
    const bytes = new Uint8Array(await file.arrayBuffer())
    if (!sniffOk(file.type, bytes)) return json(req, { error: 'This file does not look like its type. Upload the original PDF or image.' }, 400)

    const str = (k: string) => { const v = form.get(k); return typeof v === 'string' && v.trim() ? v.trim() : null }
    const title = str('title'); const docType = str('doc_type')
    if (!title) return json(req, { error: 'A title is required.' }, 400)

    const name = cleanName(file.name)
    const boundary = 'b' + crypto.randomUUID().replaceAll('-', '')
    const meta = JSON.stringify({ name: `${new Date().toISOString().slice(0, 10)} ${name}`, parents: [Deno.env.get('DRIVE_FOLDER_ID')] })
    const enc = new TextEncoder()
    const head = enc.encode(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${file.type}\r\n\r\n`)
    const tail = enc.encode(`\r\n--${boundary}--`)
    const payload = new Uint8Array(head.length + bytes.length + tail.length)
    payload.set(head, 0); payload.set(bytes, head.length); payload.set(tail, head.length + bytes.length)

    const t = await driveToken()
    const up = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', {
      method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': `multipart/related; boundary=${boundary}` }, body: payload,
    })
    const upj = await up.json()
    if (!up.ok || !upj.id) return json(req, { error: 'Drive refused the upload.' }, 502)

    const { data: id, error } = await db.rpc('add_fund_file', {
      p_title: title, p_doc_type: docType, p_drive_file_id: upj.id, p_file_name: name, p_mime_type: file.type,
      p_size_bytes: file.size, p_event_id: str('event_id'), p_expense_batch_id: str('expense_batch_id'), p_donation_batch_id: null,
    })
    if (error) {
      // The database refused it: do not leave an orphan file in Drive.
      await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(upj.id)}`, { method: 'DELETE', headers: { Authorization: 'Bearer ' + t } }).catch(() => {})
      return json(req, { error: error.message }, 400)
    }
    return json(req, { id })
  } catch (e) {
    console.error('fund-documents', (e as Error).message)
    return json(req, { error: 'Something went wrong. Try again.' }, 500)
  }
})
