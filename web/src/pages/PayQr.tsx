import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { Icon } from '../components/Icon'
import { WhatsAppIcon } from '../components/WhatsAppIcon'
import { isMobileDevice, paidMessage } from '../lib/fees'
import { associationWhatsappHref } from '../lib/services'

type Props = {
  uri: string
  note: string
  amount: number
  vpa: string
  payee: string
  name: string
  houseNo: string
}

async function copy(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true } catch { return false }
}

export default function PayQr({ uri, note, amount, vpa, payee, name, houseNo }: Props) {
  const [src, setSrc] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const [copied, setCopied] = useState<'vpa' | 'note' | 'failed' | null>(null)
  const [tapped, setTapped] = useState(false)
  const [reported, setReported] = useState(false)
  const mobile = typeof navigator !== 'undefined' && isMobileDevice(navigator.userAgent, navigator.maxTouchPoints)

  useEffect(() => {
    let cancelled = false
    QRCode.toDataURL(uri, { margin: 2, width: 240 })
      .then((url) => { if (!cancelled) { setSrc(url); setFailed(false) } })
      .catch(() => { if (!cancelled) setFailed(true) })
    return () => { cancelled = true }
  }, [uri])

  const doCopy = async (what: 'vpa' | 'note') => {
    const ok = await copy(what === 'vpa' ? vpa : note)
    setCopied(ok ? what : 'failed')
  }

  const reportHref = `${associationWhatsappHref()}?text=${encodeURIComponent(paidMessage({ name, houseNo, amount, note }))}`

  const qr = (
    <div className="pay-qr-box">
      {src && <img src={src} width={240} height={240} alt={`UPI QR code to pay Rs ${amount} with note ${note}`} />}
      {failed && <p className="error">Could not draw the QR code. Use the UPI ID below.</p>}
    </div>
  )

  return (
    <div className="pay-qr">
      <p className="pay-to">Paying <strong>{payee}</strong>: Rs {amount}</p>

      {mobile ? (
        <>
          <a className="pay-cta" href={uri} onClick={() => setTapped(true)}>
            <Icon name="indian-rupee" size={20} /> Pay Rs {amount} in UPI app
          </a>
          <details className="pay-other">
            <summary>Pay from another phone (scan QR)</summary>
            {qr}
          </details>
        </>
      ) : (
        <>
          <p className="muted">Scan with any UPI app on your phone.</p>
          {qr}
        </>
      )}

      <div className="pay-copy">
        <p className="muted">If your UPI app doesn't fill these in, enter them yourself.</p>
        <button type="button" className="secondary press" onClick={() => doCopy('vpa')}>
          <Icon name="copy" size={16} /> {copied === 'vpa' ? 'Copied' : `Copy UPI ID ${vpa}`}
        </button>
        <button type="button" className="secondary press" onClick={() => doCopy('note')}>
          <Icon name="copy" size={16} /> {copied === 'note' ? 'Copied' : `Copy note ${note}`}
        </button>
        {copied === 'failed' && <p className="error">Could not copy. Select the text and copy it by hand.</p>}
      </div>

      <div className={`pay-done${tapped ? ' pay-done-next' : ''}`}>
        {reported ? (
          <p className="pay-pending" role="status">
            <Icon name="clock" size={16} /> Sent. This shows as paid once the committee confirms the payment.
          </p>
        ) : (
          <>
            <p className="muted">After paying, tell the committee so they can record it.</p>
            <a className="wa-btn block press" href={reportHref} target="_blank" rel="noopener noreferrer"
              onClick={() => setReported(true)}>
              <WhatsAppIcon size={18} color="currentColor" /> I've paid, send the reference
            </a>
          </>
        )}
      </div>
    </div>
  )
}
