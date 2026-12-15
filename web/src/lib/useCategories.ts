import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import type { Category } from './services'

/** The directory's categories from the database (approved for residents, plus pending for admins), in display order. */
export function useCategories(): { categories: Category[]; reload: () => Promise<void> } {
  const [categories, setCategories] = useState<Category[]>([])
  const reload = useCallback(async () => {
    const { data } = await supabase.rpc('list_categories')
    setCategories((data as Category[] | null) ?? [])
  }, [])
  useEffect(() => { reload() }, [reload])
  return { categories, reload }
}
