import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import type { Category } from './services'

/**
 * The directory's categories from the database (approved for residents, plus pending for admins), in display order.
 * `loaded` turns true after the first answer, success or not; `error` carries the message when the load failed.
 */
export function useCategories(): { categories: Category[]; loaded: boolean; error: string | null; reload: () => Promise<void> } {
  const [categories, setCategories] = useState<Category[]>([])
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const reload = useCallback(async () => {
    const { data, error: err } = await supabase.rpc('list_categories')
    if (err) setError(err.message)
    else { setError(null); setCategories((data as Category[] | null) ?? []) }
    setLoaded(true)
  }, [])
  useEffect(() => { reload() }, [reload])
  return { categories, loaded, error, reload }
}
