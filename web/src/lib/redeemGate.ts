// Runs the pending-invite redeem at most once, and lets concurrent callers share its result.
// resolves true = redeemed, false = failed, null = nothing pending.
export function createRedeemGate(
  take: () => string | null,
  redeem: (token: string) => Promise<boolean>,
): () => Promise<boolean | null> {
  let inFlight: Promise<boolean> | null = null
  return () => {
    if (inFlight) return inFlight
    const token = take()
    if (!token) return Promise.resolve(null)
    const p: Promise<boolean> = redeem(token).catch(() => false).finally(() => { if (inFlight === p) inFlight = null })
    inFlight = p
    return p
  }
}
