import { useEffect, useState, type ReactNode } from 'react'
import QRCode from 'qrcode'
import { Icon } from '../components/Icon'
import { isMobileDevice } from '../lib/fees'

type Props = {
  uri: string
  note: string
  amount: number
  vpa: string
  payee: string
  /** Shown right under the main pay action (the button on a phone, the QR on a desktop), above the secondary options. */
  children?: ReactNode
}

async function copy(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true } catch { return false }
}

export default function PayQr({ uri, note, amount, vpa, payee, children }: Props) {
  const [src, setSrc] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const [copied, setCopied] = useState<'vpa' | 'failed' | null>(null)
  const mobile = typeof navigator !== 'undefined' && isMobileDevice(navigator.userAgent, navigator.maxTouchPoints)

  useEffect(() => {
    let cancelled = false
    QRCode.toDataURL(uri, { margin: 2, width: 240 })
      .then((url) => { if (!cancelled) { setSrc(url); setFailed(false) } })
      .catch(() => { if (!cancelled) setFailed(true) })
    return () => { cancelled = true }
  }, [uri])

  const doCopy = async () => {
    const ok = await copy(vpa)
    setCopied(ok ? 'vpa' : 'failed')
  }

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
          <a className="pay-cta" href={uri}>
            <Icon name="indian-rupee" size={20} /> Pay Rs {amount} in UPI app
          </a>
          {children}
          <details className="pay-other">
            <summary>Pay from another phone (scan QR)</summary>
            {qr}
          </details>
        </>
      ) : (
        <>
          <p className="muted">Scan with any UPI app on your phone.</p>
          {qr}
          {children}
        </>
      )}

      <div className="pay-copy">
        <p className="muted">If your UPI app doesn't fill in the UPI ID, enter it yourself.</p>
        <button type="button" className="secondary press" onClick={doCopy}>
          <Icon name="copy" size={16} /> {copied === 'vpa' ? 'Copied' : `Copy UPI ID ${vpa}`}
        </button>
        {copied === 'failed' && <p className="error">Could not copy. Select the text and copy it by hand.</p>}
      </div>
    </div>
  )
}
