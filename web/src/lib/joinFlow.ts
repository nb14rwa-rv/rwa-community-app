// Pure decisions for the /join page and the "invite not used" banner.

/** A signed-in account counts as linked once it has a verified house, or is an admin. */
export function isLinked(houses: readonly string[] | null | undefined, isAdmin: boolean): boolean {
  return isAdmin || (houses?.length ?? 0) > 0
}

export type JoinStep = 'already-signed-in' | 'no-token' | 'preview'

/**
 * What /join shows first. Only a linked account is turned away as "already signed in": a signed-in account
 * with no house (for example after Google sign-in without a link) can still use the invite.
 */
export function joinStep(o: { signedIn: boolean; linked: boolean; hasToken: boolean }): JoinStep {
  if (o.signedIn && o.linked) return 'already-signed-in'
  return o.hasToken ? 'preview' : 'no-token'
}

/** A failed invite on an account that already has a house (or is an admin) would otherwise go unnoticed. */
export function showInviteFailedBanner(o: { inviteFailed: boolean; houses: readonly string[]; isAdmin: boolean }): boolean {
  return o.inviteFailed && isLinked(o.houses, o.isAdmin)
}
