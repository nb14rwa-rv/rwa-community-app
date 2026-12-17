import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { supabase } from '../lib/supabase'
import { inviteUrl, inviteMessage, expiryLabel, whatsAppShareUrl } from '../lib/invite'
import type { InvitePerson } from '../lib/inviteTypes'
import { Icon } from '../components/Icon'
import { WhatsAppIcon } from '../components/WhatsAppIcon'

type Role = 'owner' | 'tenant' | 'member'
type Channel = 'link' | 'qr'
type Issued = { channel: Channel; token: string; expiresAt: string }

export default function InvitePanel({ person, onChanged, requestMobile }: { person: InvitePerson; onChanged: () => void; requestMobile?: string }) {
  const [issued, setIssued] = useState<Issued | null>(null)
  const [qrSrc, setQrSrc] = useState<string | null>(null)
  const [needRole, setNeedRole] = useState(false)
  const [role, setRole] = useState<Role>('owner')
  const [pending, setPending] = useState<Channel | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [phoneSaved, setPhoneSaved] = useState(false)

  const url = issued ? inviteUrl(window.location.origin, issued.token) : null

  useEffect(() => {
    if (!url || issued?.channel !== 'qr') return
    let cancelled = false
    QRCode.toDataURL(url, { margin: 2, width: 240 })
      .then((d) => { if (!cancelled) setQrSrc(d) })
      .catch(() => { if (!cancelled) setError('Could not draw the QR code.') })
    return () => { cancelled = true }
  }, [url, issued?.channel])

  function dismiss() { setPhoneSaved(false); setIssued(null); setQrSrc(null); setCopied(false) }

  async function issue(channel: Channel, withRole: Role | null) {
    setBusy(true); setError(null); setCopied(false); setQrSrc(null)
    const { data, error: err } = await supabase.rpc('issue_invite', {
      p_person_id: person.person_id, p_channel: channel, p_role: withRole,
    })
    setBusy(false)
    if (err) {
      if (/choose a role/i.test(err.message)) { setNeedRole(true); setPending(channel); return }
      setError(err.message)
      return
    }
    setNeedRole(false); setPending(null)
    // The mobile from the resident's request goes onto their record, so the committee need not retype it.
    setPhoneSaved(false)
    if (requestMobile) {
      const { error: pe } = await supabase.rpc('set_member_phone', { p_person_id: person.person_id, p_phone: requestMobile })
      if (pe) setError(`Invite created, but the mobile was not saved: ${pe.message}`)
      else setPhoneSaved(true)
    }
    setIssued({ channel, token: data as string, expiresAt: new Date(Date.now() + 15 * 60_000).toISOString() })
    onChanged()
  }

  async function copy() {
    if (!issued || !url) return
    const text = inviteMessage({ firstName: person.full_name.split(' ')[0], url, channel: 'link' })
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000) }
    catch { setError('Could not copy. Select the text and copy it by hand.') }
  }

  async function revoke() {
    if (!person.invite_id) return
    setBusy(true); setError(null)
    const { error: err } = await supabase.rpc('revoke_invite', { p_invite_id: person.invite_id })
    setBusy(false)
    if (err) { setError(err.message); return }
    dismiss(); onChanged()
  }

  async function unlink() {
    if (!window.confirm(`Unlink ${person.full_name} from their sign-in? They will need a new invite to get back in.`)) return
    setBusy(true); setError(null)
    const { error: err } = await supabase.rpc('unlink_person', { p_person_id: person.person_id })
    setBusy(false)
    if (err) { setError(err.message); return }
    dismiss(); onChanged()
  }

  const label = (c: Channel) => (c === 'link' ? 'WhatsApp link' : 'Show QR')

  const first = person.full_name.split(' ')[0]
  const pill = person.linked
    ? { cls: 'pill-good', icon: 'circle-check' as const, text: 'Signed in' }
    : ({
        none: { cls: '', icon: 'clock' as const, text: 'No invite sent' },
        sent: { cls: 'pill-warn', icon: 'clock' as const, text: 'Invite sent' },
        redeemed: { cls: 'pill-good', icon: 'circle-check' as const, text: 'Invite used' },
        expired: { cls: 'pill-bad', icon: 'clock' as const, text: 'Invite expired' },
        revoked: { cls: 'pill-bad', icon: 'x' as const, text: 'Invite revoked' },
      })[person.status]

  return (
    <article className="queue-item">
      <div className="queue-head">
        <span className="queue-title"><span className="door">{person.house_no}</span> · {person.full_name}</span>
        <span className={`pill ${pill.cls}`}><Icon name={pill.icon} size={14} />{pill.text}</span>
      </div>
      {!person.linked && person.status === 'sent' && person.expires_at && (
        <p className="queue-meta"><span><Icon name="clock" size={14} />{expiryLabel(person.expires_at)}, not used yet</span></p>
      )}

      {!person.linked && (
        <div className="queue-actions">
          <button className="wa-btn press" disabled={busy} onClick={() => issue('link', null)}>
            <WhatsAppIcon size={18} color="currentColor" />{person.status === 'sent' ? 'Reissue link' : 'WhatsApp link'}
          </button>
          <button className="secondary btn-icon press" disabled={busy} onClick={() => issue('qr', null)}>
            <Icon name="qr-code" size={18} />{person.status === 'sent' ? 'Reissue QR' : 'Show QR'}
          </button>
          {person.status === 'sent' && (
            <button className="quiet press" disabled={busy} onClick={revoke}>Revoke</button>
          )}
        </div>
      )}

      {needRole && pending && (
        <div className="role-row">
          <label>No household yet. Add them as
            <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
              <option value="owner">Owner</option>
              <option value="tenant">Tenant</option>
              <option value="member">Family member</option>
            </select>
          </label>
          <button className="btn-icon press" disabled={busy} onClick={() => issue(pending, role)}>
            Continue: {label(pending)}
          </button>
        </div>
      )}

      {issued?.channel === 'link' && url && (
        <div className="admin-body" style={{ padding: 0 }}>
          <label>Message to send
            <textarea readOnly rows={4} value={inviteMessage({ firstName: first, url, channel: 'link' })} />
          </label>
          <div className="queue-actions">
            <button className="btn-icon press" onClick={copy}>
              <Icon name={copied ? 'check' : 'copy'} size={18} />{copied ? 'Copied' : 'Copy message'}
            </button>
            <a className="wa-btn press" target="_blank" rel="noopener noreferrer"
              href={whatsAppShareUrl(inviteMessage({ firstName: first, url, channel: 'link' }))}>
              <WhatsAppIcon size={18} color="currentColor" />Open in WhatsApp
            </a>
            <button className="quiet neutral press" onClick={dismiss}>Hide</button>
          </div>
        </div>
      )}

      {issued?.channel === 'qr' && (
        <div className="pay-qr">
          {qrSrc && <img src={qrSrc} width={240} height={240} alt={`Invite QR code for ${person.full_name}`} />}
          <p className="muted">{expiryLabel(issued.expiresAt)}. Show it to them to scan; do not photograph or share it.</p>
          <button className="secondary press" onClick={dismiss}>Hide</button>
        </div>
      )}

      {person.linked && (
        <div className="queue-actions">
          <button className="quiet press" disabled={busy} onClick={unlink}>Unlink sign-in</button>
        </div>
      )}

      {phoneSaved && requestMobile && <p className="muted"><Icon name="circle-check" size={14} /> Mobile {requestMobile} saved to {first}'s record.</p>}
      {error && <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{error}</span></p>}
    </article>
  )
}
