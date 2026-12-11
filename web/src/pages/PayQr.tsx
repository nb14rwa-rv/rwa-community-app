import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { Icon } from '../components/Icon'

export default function PayQr({ uri, note, amount }: { uri: string; note: string; amount: number }) {
  const [src, setSrc] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    QRCode.toDataURL(uri, { margin: 2, width: 240 })
      .then((url) => { if (!cancelled) { setSrc(url); setFailed(false) } })
      .catch(() => { if (!cancelled) setFailed(true) })
    return () => { cancelled = true }
  }, [uri])

  return (
    <div className="pay-qr">
      {src && <img src={src} width={240} height={240} alt={`UPI QR code to pay Rs ${amount} with note ${note}`} />}
      {failed && <p className="error">Could not draw the QR code. Use the button below.</p>}
      <p className="muted">Keep this note when paying: <strong>{note}</strong></p>
      <a className="pay-open" href={uri}>Open in UPI app <Icon name="external-link" size={16} /></a>
    </div>
  )
}
