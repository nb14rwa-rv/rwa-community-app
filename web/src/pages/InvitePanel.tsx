import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { supabase } from '../lib/supabase'
import { inviteUrl, inviteMessage, expiryLabel, whatsAppWebUrl } from '../lib/invite'
import type { InvitePerson } from '../lib/inviteTypes'
import { Icon } from '../components/Icon'

type Role = 'owner' | 'tenant' | 'member'
type Channel = 'link' | 'qr'
type Issued = { channel: Channel; token: string; expiresAt: string }

const STATUS_TEXT: Record<InvitePerson['status'], string> = {
  none: 'No invite sent',
  sent: 'Invite sent, not used yet',
  redeemed: 'Invite used',
  expired: 'Invite expired',
  revoked: 'Invite revoked',
}

export default function InvitePanel({ person, onChanged }: { person: InvitePerson; onChanged: () => void }) {
  const [issued, setIssued] = useState<Issued | null>(null)
  const [qrSrc, setQrSrc] = useState<string | null>(null)
  const [needRole, setNeedRole] = useState(false)
  const [role, setRole] = useState<Role>('owner')
  const [pending, setPending] = useState<Channel | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  const url = issued ? inviteUrl(window.location.origin, issued.token) : null

  useEffect(() => {
    if (!url || issued?.channel !== 'qr') return
    let cancelled = false
    QRCode.toDataURL(url, { margin: 2, width: 240 })
      .then((d) => { if (!cancelled) setQrSrc(d) })
      .catch(() => { if (!cancelled) setError('Could not draw the QR code.') })
    return () => { cancelled = true }
  }, [url, issued?.channel])

  function dismiss() { setIssued(null); setQrSrc(null); setCopied(false) }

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

  return (
    <article className="claim surface">
      <p><strong>{person.house_no}</strong> · {person.full_name}</p>
      <p className="muted">
        {person.linked ? 'Signed in with an account' : STATUS_TEXT[person.status]}
        {person.status === 'sent' && person.expires_at && <> · {expiryLabel(person.expires_at)}</>}
      </p>

      {!person.linked && (
        <div className="row">
          <button className="btn-icon press" disabled={busy} onClick={() => issue('link', null)}>
            <Icon name="message-circle" size={18} />{person.status === 'sent' ? 'Reissue as link' : 'WhatsApp link'}
          </button>
          <button className="secondary press" disabled={busy} onClick={() => issue('qr', null)}>
            {person.status === 'sent' ? 'Reissue as QR' : 'Show QR'}
          </button>
          {person.status === 'sent' && (
            <button className="secondary press" disabled={busy} onClick={revoke}>Revoke</button>
          )}
        </div>
      )}

      {needRole && pending && (
        <div className="row">
          <label>This person has no household yet. Add them as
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
        <div>
          <label>Message to send
            <textarea readOnly rows={4} value={inviteMessage({ firstName: person.full_name.split(' ')[0], url, channel: 'link' })} />
          </label>
          <div className="row">
            <button className="btn-icon press" onClick={copy}>
              <Icon name={copied ? 'check' : 'copy'} size={18} />{copied ? 'Copied' : 'Copy'}
            </button>
            <a className="btn-icon press" target="_blank" rel="noopener noreferrer"
              href={whatsAppWebUrl(inviteMessage({ firstName: person.full_name.split(' ')[0], url, channel: 'link' }))}>
              <Icon name="external-link" size={18} />Open in WhatsApp Web
            </a>
            <button className="secondary press" onClick={dismiss}>Hide</button>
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
        <div className="row">
          <button className="secondary press" disabled={busy} onClick={unlink}>Unlink</button>
        </div>
      )}

      {error && <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{error}</span></p>}
    </article>
  )
}
