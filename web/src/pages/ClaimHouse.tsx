import { useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import type { Me } from '../lib/session'
import { Icon } from '../components/Icon'

export default function ClaimHouse({ me }: { me: Me }) {
  const [houseNo, setHouseNo] = useState('')
  const [code, setCode] = useState('')
  const [role, setRole] = useState<'owner' | 'tenant' | 'member'>('owner')
  const [name, setName] = useState(me.session?.user.user_metadata?.full_name ?? '')
  const [phone, setPhone] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  if (me.pendingClaim?.status === 'pending') {
    return (
      <section className="card surface">
        <h2>Claim sent for house {me.pendingClaim.house_no}</h2>
        <p>{role === 'owner'
          ? 'The committee will check it and approve it.'
          : 'Your household’s primary contact or the committee will approve it.'}</p>
      </section>
    )
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setError(null)
    const { error } = await supabase.rpc('claim_house', {
      p_house_no: houseNo.trim().toUpperCase(), p_code: code, p_role: role,
      p_full_name: name.trim(), p_phone: phone.trim() || null,
    })
    setBusy(false)
    if (error) setError(error.message)
    else await me.refresh()
  }

  return (
    <section className="card surface">
      <h2>Claim your house</h2>
      {me.inviteFailed && (
        <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>That invite link is no longer valid. Ask the committee for a new one.</span></p>
      )}
      <p className="muted">Use the invite code the committee sent you privately.</p>
      {me.pendingClaim && me.pendingClaim.status !== 'approved' && (
        <p className="warn">Your last claim was {me.pendingClaim.status}. Contact the secretary if this is wrong.</p>
      )}
      <form onSubmit={submit}>
        <label>House number<input value={houseNo} onChange={(e) => setHouseNo(e.target.value)} placeholder="e.g. 91A or 13-5C" required /></label>
        <label>Invite code<input value={code} onChange={(e) => setCode(e.target.value)} required autoComplete="off" /></label>
        <label>I am the
          <select value={role} onChange={(e) => setRole(e.target.value as typeof role)}>
            <option value="owner">Owner</option>
            <option value="tenant">Tenant</option>
            <option value="member">Family member</option>
          </select>
        </label>
        <label>Your name<input value={name} onChange={(e) => setName(e.target.value)} required /></label>
        <label>Phone (optional)<input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" /></label>
        {error && <p className="error form-error" role="alert"><Icon name="triangle-alert" size={18} /><span>{error}</span></p>}
        <button className="press" disabled={busy}>{busy ? 'Sending…' : 'Send claim'}</button>
      </form>
    </section>
  )
}
