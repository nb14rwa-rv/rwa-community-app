import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { isMobileDevice, reminderUrl } from '../lib/fees'
import { reminderPhone, reminderStatus } from '../lib/reminders'
import { Icon } from './Icon'
import { WhatsAppIcon } from './WhatsAppIcon'
import '../pages/dashboard.css'

/** Copy button. If the clipboard is missing or refuses, shows the text in a read-only box instead. */
export function CopyReminder({ text, label }: { text: string; label: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'manual'>('idle')
  const [justCopied, setJustCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      if (timer.current) clearTimeout(timer.current)
    }
  }, [])
  const copy = async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('no clipboard')
      await navigator.clipboard.writeText(text)
      if (!mounted.current) return
      setState('copied')
      setJustCopied(true)
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => { if (mounted.current) setJustCopied(false) }, 1500)
    } catch {
      if (mounted.current) setState('manual')
    }
  }
  return (
    <>
      <button type="button" className="copy-btn" onClick={copy}>
        <Icon name={justCopied ? 'check' : 'copy'} size={18} className={justCopied ? 'icon-draw' : undefined} /> {label}
      </button>
      <span aria-live="polite" className="visually-hidden">{justCopied ? 'Copied' : ''}</span>
      {state === 'manual' && (
        <textarea
          className="copy-fallback"
          readOnly
          value={text}
          aria-label="Reminder text to copy by hand"
          onFocus={(e) => e.currentTarget.select()}
        />
      )}
    </>
  )
}

/**
 * Opens WhatsApp with the text ready and logs that it was sent. Within a week of the last one it asks first.
 * The log records that an admin opened WhatsApp to send, not that WhatsApp delivered it.
 */
export function SendReminder({ text, label, door, lastSentAt, onSent, disabledReason }: {
  text: string; label: string; door: string | null; lastSentAt: string | null; onSent: (key: string, at: string) => void; disabledReason?: string | null
}) {
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const status = reminderStatus(lastSentAt)
  const mobile = isMobileDevice(navigator.userAgent, navigator.maxTouchPoints)

  async function send() {
    if (status.recent && !confirming) { setConfirming(true); return }
    setConfirming(false); setBusy(true); setError(null)
    // Open the tab now (a tap is needed for it to be allowed), point it at the chat once the phone number is known.
    const tab = window.open('', '_blank')
    if (tab) tab.opener = null
    try {
      let phone: string | null = null
      if (door) {
        const { data } = await supabase.rpc('household_detail', { p_house_no: door })
        phone = reminderPhone((data as { is_head?: boolean; phones?: string[] | null }[] | null) ?? [])
      }
      const url = reminderUrl(phone, text, mobile)
      if (tab) tab.location.href = url; else window.location.href = url
      const { data: at, error: err } = await supabase.rpc('log_reminder', door ? { p_kind: 'door', p_house_no: door } : { p_kind: 'group' })
      if (err) throw err
      onSent(door ?? 'group', String(at))
    } catch (e) {
      setError(e instanceof Error ? `Opened WhatsApp, but could not record it: ${e.message}` : 'Opened WhatsApp, but could not record it.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="send-reminder">
      <button type="button" className={confirming ? 'wa-btn confirming press' : 'wa-btn press'} onClick={send} disabled={busy || !!disabledReason}>
        <WhatsAppIcon size={20} color="currentColor" /> {confirming ? `Reminded ${status.days === 0 ? 'today' : `${status.days} day${status.days === 1 ? '' : 's'} ago`}. Send again?` : label}
      </button>
      {confirming && <button type="button" className="link press" onClick={() => setConfirming(false)}>Cancel</button>}
      {disabledReason && <small className="muted">{disabledReason}</small>}
      <small className={status.recent ? 'muted reminded-recent' : 'muted'}>{status.text}</small>
      {error && <small className="error" role="alert">{error}</small>}
    </div>
  )
}

