import { useEffect, useState, type ReactNode } from 'react'
import QRCode from 'qrcode'
import { Icon } from '../components/Icon'
import { dataUrlToFile, isMobileDevice, savedQrMayBeRefused } from '../lib/fees'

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
    // Drawn large so the saved picture still reads well; shown at 240px.
    QRCode.toDataURL(uri, { margin: 2, width: 720 })
      .then((url) => { if (!cancelled) { setSrc(url); setFailed(false) } })
      .catch(() => { if (!cancelled) setFailed(true) })
    return () => { cancelled = true }
  }, [uri])

  const qrName = `RWA-payment-QR-Rs${amount}.png`
  const qrFile = mobile && src ? dataUrlToFile(src, qrName) : null
  // Only offered where the phone can pass a picture to another app.
  const shareFile = qrFile && navigator.canShare?.({ files: [qrFile] }) ? qrFile : null
  const [shareFailed, setShareFailed] = useState(false)

  const doShare = async (file: File) => {
    setShareFailed(false)
    try {
      await navigator.share({ files: [file] })
    } catch (e) {
      // Closing the share menu is not an error.
      if (!(e instanceof Error && e.name === 'AbortError')) setShareFailed(true)
    }
  }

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
          {qr}
          {shareFile && (
            <>
              <button type="button" className="pay-cta press" onClick={() => doShare(shareFile)}>
                <Icon name="indian-rupee" size={20} /> Pay Rs {amount} with UPI app
              </button>
              <p className="muted">Choose PhonePe, Google Pay or another UPI app, then check the amount and pay.</p>
              {shareFailed && <p className="error">Could not share the QR. Save it instead.</p>}
              <p className="muted">App not listed, or it did not work?</p>
            </>
          )}
          {src && (
            <a className={shareFile ? 'pay-save' : 'pay-cta'} href={src} download={qrName}>
              Save QR image
            </a>
          )}
          <ol className="pay-steps">
            <li>Save the QR image above. On an iPhone, press and hold the picture, then Add to Photos.</li>
            <li>Open Google Pay, PhonePe or any UPI app and tap Scan.</li>
            <li>Choose the saved picture from your gallery.</li>
            <li>Check the amount is Rs {amount} and pay.</li>
          </ol>
          {savedQrMayBeRefused(amount) && (
            <p className="error">
              UPI apps may refuse a saved QR above Rs 2,000. Copy the UPI ID below and enter Rs {amount} yourself,
              or scan this QR from another phone.
            </p>
          )}
          {children}
        </>
      ) : (
        <>
          <p className="muted">Scan with any UPI app on your phone.</p>
          {qr}
          {children}
        </>
      )}

      <div className="pay-copy">
        <p className="muted">Or pay to the UPI ID. Type the amount, and add this note: <strong>{note}</strong></p>
        <button type="button" className="secondary press" onClick={doCopy}>
          <Icon name="copy" size={16} /> {copied === 'vpa' ? 'Copied' : `Copy UPI ID ${vpa}`}
        </button>
        {copied === 'failed' && <p className="error">Could not copy. Select the text and copy it by hand.</p>}
      </div>
    </div>
  )
}
