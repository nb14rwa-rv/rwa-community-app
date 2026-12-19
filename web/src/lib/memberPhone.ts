import { supabase } from './supabase'
import { INVALID_MOBILE_NOTE, type PhoneEntry } from './mobileField'

/**
 * Applies a resolved mobile entry after the main action (payment, claim, donation) has already succeeded.
 * Returns a note for the user when the number was not saved, or null when nothing went wrong.
 */
export async function phoneNote(personId: string, entry: PhoneEntry): Promise<string | null> {
  if (entry.kind === 'skip') return null
  if (entry.kind === 'invalid') return INVALID_MOBILE_NOTE
  const { error } = await supabase.rpc('set_member_phone', { p_person_id: personId, p_phone: entry.mobile })
  return error ? `The mobile number was not saved: ${error.message}` : null
}
