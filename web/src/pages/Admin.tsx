import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { Icon } from '../components/Icon'
import InvitesSection from './InvitesSection'
import ListingsSection from './ListingsSection'

type Claim = { id: string; house_no: string; claimed_role: string; full_name: string; phone: string | null; created_at: string }
type SeedPerson = { id: string; house_no: string; full_name: string; age: number | null; source: string }

export default function Admin() {
  const [claims, setClaims] = useState<Claim[]>([])
  const [seeds, setSeeds] = useState<Record<string, SeedPerson[]>>({})
  const [pick, setPick] = useState<Record<string, string>>({})
  const [msg, setMsg] = useState<string | null>(null)

  async function load() {
    const { data } = await supabase.from('house_claims')
      .select('id,house_no,claimed_role,full_name,phone,created_at').eq('status', 'pending').order('created_at')
    const list = data ?? []
    setClaims(list)
    const houses = [...new Set(list.map((c) => c.house_no))]
    if (houses.length) {
      const { data: ppl } = await supabase.from('people').select('id,house_no,full_name,age,source')
        .in('house_no', houses).is('user_id', null)
      const byHouse: Record<string, SeedPerson[]> = {}
      for (const p of ppl ?? []) (byHouse[p.house_no] ??= []).push(p)
      setSeeds(byHouse)
    }
  }
  useEffect(() => { load() }, [])

  async function approve(c: Claim) {
    const { error } = await supabase.rpc('approve_claim', { p_claim_id: c.id, p_person_id: pick[c.id] || null })
    setMsg(error ? error.message : `Approved ${c.full_name} for ${c.house_no}`); load()
  }
  async function reject(c: Claim, disputed: boolean) {
    const note = prompt(disputed ? 'Why is this house disputed?' : 'Reason for rejecting?') ?? ''
    const { error } = await supabase.rpc('reject_claim', { p_claim_id: c.id, p_note: note, p_disputed: disputed })
    setMsg(error ? error.message : `${disputed ? 'Marked disputed' : 'Rejected'}: ${c.house_no}`); load()
  }

  return (
    <>
    <InvitesSection />
    <ListingsSection />
    <section className="card surface">
      <h2>Claims waiting ({claims.length})</h2>
      {msg && <p className="muted">{msg}</p>}
      {claims.map((c) => (
        <article key={c.id} className="claim surface">
          <p><strong>{c.house_no}</strong> · {c.full_name} · {c.claimed_role}{c.phone && <> · {c.phone}</>}</p>
          <label>Match to existing record
            <select value={pick[c.id] ?? ''} onChange={(e) => setPick({ ...pick, [c.id]: e.target.value })}>
              <option value="">New person (no match)</option>
              {(seeds[c.house_no] ?? []).map((p) => (
                <option key={p.id} value={p.id}>{p.full_name}{p.age != null ? `, ${p.age}` : ''} ({p.source === 'voter_roll_342' ? 'voter roll' : '2022 register'})</option>
              ))}
            </select>
          </label>
          <div className="row">
            <button className="btn-icon press" onClick={() => approve(c)}><Icon name="check" size={18} />Approve</button>
            <button className="secondary press" onClick={() => reject(c, false)}>Reject</button>
            <button className="secondary press" onClick={() => reject(c, true)}>Disputed</button>
          </div>
        </article>
      ))}
    </section>
    </>
  )
}
