import { supabase } from './supabase'

// Stored fund documents go through the fund-documents Edge Function (Drive is private to the association).
const base = `${import.meta.env.VITE_SUPABASE_URL as string}/functions/v1/fund-documents`

async function headers(extra: Record<string, string> = {}): Promise<Record<string, string> | null> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) return null
  return { Authorization: `Bearer ${token}`, apikey: import.meta.env.VITE_SUPABASE_ANON_KEY as string, ...extra }
}

async function failure(r: Response): Promise<string> {
  try { return ((await r.json()) as { error?: string }).error ?? 'Something went wrong.' } catch { return 'Something went wrong.' }
}

/** Uploads a file; returns an error message, or null on success. */
export async function uploadFundFile(a: {
  file: File; title: string; docType: string; eventId: string | null; expenseBatchId: string | null
}): Promise<string | null> {
  const h = await headers()
  if (!h) return 'Sign in again.'
  const form = new FormData()
  form.set('file', a.file); form.set('title', a.title.trim()); form.set('doc_type', a.docType)
  if (a.eventId && !a.expenseBatchId) form.set('event_id', a.eventId)
  if (a.expenseBatchId) form.set('expense_batch_id', a.expenseBatchId)
  try {
    const r = await fetch(base, { method: 'POST', headers: h, body: form })
    return r.ok ? null : await failure(r)
  } catch { return 'Could not reach the server. Check the connection and try again.' }
}

/** Opens a stored file in a new tab. The tab is opened first so the browser does not block it. */
export async function openFundFile(id: string): Promise<string | null> {
  const win = window.open('', '_blank')
  const h = await headers()
  if (!h) { win?.close(); return 'Sign in again.' }
  try {
    const r = await fetch(`${base}?id=${encodeURIComponent(id)}`, { headers: h })
    if (!r.ok) { win?.close(); return await failure(r) }
    const url = URL.createObjectURL(await r.blob())
    if (win) win.location.href = url
    else window.location.href = url
    setTimeout(() => URL.revokeObjectURL(url), 5 * 60_000)
    return null
  } catch { win?.close(); return 'Could not reach the server. Check the connection and try again.' }
}

/** Removes a stored file from the list and from Drive. Returns an error message, or null. */
export async function deleteFundFile(id: string): Promise<string | null> {
  const h = await headers({ 'Content-Type': 'application/json' })
  if (!h) return 'Sign in again.'
  try {
    const r = await fetch(base, { method: 'POST', headers: h, body: JSON.stringify({ action: 'delete', id }) })
    return r.ok ? null : await failure(r)
  } catch { return 'Could not reach the server. Check the connection and try again.' }
}
