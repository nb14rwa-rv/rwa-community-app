import { useCallback, useEffect, useState } from 'react'

type Result<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>

/** Loads one list for an RWA section. `query` must be stable (define it at module level). */
export function useRwaRows<T>(query: () => Result<T>) {
  const [rows, setRows] = useState<T[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let cancelled = false
    query().then(({ data, error: err }) => {
      if (cancelled) return
      setError(err ? err.message : null)
      setRows(data ?? [])
    })
    return () => { cancelled = true }
  }, [query, tick])
  const reload = useCallback(() => setTick((t) => t + 1), [])
  return { rows, error, reload }
}
