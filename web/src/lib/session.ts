import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './supabase'
import { takePendingInvite } from './pendingInvite'
import { createRedeemGate } from './redeemGate'

const redeemPending = createRedeemGate(takePendingInvite, async (p_token) => {
  const r = await supabase.rpc('redeem_invite', { p_token })
  return !r.error && r.data === true
})

export type Me = {
  session: Session | null
  loading: boolean
  houses: string[]          // verified houses of the signed-in user
  isAdmin: boolean
  isSuper: boolean          // the super admin, the only one who adds or ends admins
  pendingClaim: { house_no: string; status: string } | null
  inviteFailed: boolean     // a Google sign-in carried an invite link that could not be redeemed
  refresh: () => Promise<void>
}

export function useMe(): Me {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  const [houses, setHouses] = useState<string[]>([])
  const [isAdmin, setIsAdmin] = useState(false)
  const [isSuper, setIsSuper] = useState(false)
  const [pendingClaim, setPendingClaim] = useState<Me['pendingClaim']>(null)
  const [inviteFailed, setInviteFailed] = useState(false)

  async function load(s: Session | null) {
    setSession(s)
    if (!s) {
      setHouses([]); setIsAdmin(false); setIsSuper(false); setPendingClaim(null); setLoading(false)
      return
    }
    const redeemed = await redeemPending()
    if (redeemed !== null) setInviteFailed(!redeemed)
    const [h, a, sa, c] = await Promise.all([
      supabase.rpc('my_house_nos'),
      supabase.rpc('is_admin'),
      supabase.rpc('is_super_admin'),
      supabase.from('house_claims').select('house_no,status').eq('user_id', s.user.id)
        .order('created_at', { ascending: false }).limit(1),
    ])
    setHouses(((h.data as string[] | null) ?? []))
    setIsAdmin(Boolean(a.data))
    setIsSuper(Boolean(sa.data))
    setPendingClaim(c.data?.[0] ?? null)
    setLoading(false)
  }

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => load(data.session))
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => { load(s) })
    return () => sub.subscription.unsubscribe()
  }, [])

  return { session, loading, houses, isAdmin, isSuper, pendingClaim, inviteFailed, refresh: () => load(session) }
}
