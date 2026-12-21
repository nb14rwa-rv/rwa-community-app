// Donor panel helpers (admin Dashboard). Pure functions.

/** Generic WhatsApp text for people who gave to an earlier event. Names no one and mentions no amount. */
export function lapsedDonorMessage(): string {
  return [
    'Dear neighbours,',
    '',
    'Thank you to everyone who supported our earlier community events. Your gifts made them possible.',
    'We are planning the next one and would be glad to have you with us again, in whatever way suits you.',
    'There is no obligation. You can contribute through the app, or ask any committee member.',
  ].join('\n')
}

/** Two counts as whole percents that add to 100 (0/0 when there are no donors). */
export function donorSplit(a: number, b: number): { first: number; second: number } {
  const total = a + b
  if (!(total > 0)) return { first: 0, second: 0 }
  const first = Math.round((a * 100) / total)
  return { first, second: 100 - first }
}
