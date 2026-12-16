import { useEffect, useState } from 'react'

/**
 * The value, but only once it has stopped changing for `delayMs`.
 *
 * 🔴 A caller that debounces a query MUST also hand back the settled value, so
 * whoever renders can tell "these results are for what is on screen" from
 * "these results are for what used to be on screen". For `delayMs` after a
 * keystroke the query key has not changed yet, so React Query is idle and
 * still holding the PREVIOUS query's data: `isFetching` is false and
 * `isSuccess` is true while the rows describe something the person has already
 * typed over. That window opened the wrong city from the place picker once —
 * see the comment at the end of `usePlaceSearch`. Debouncing without
 * publishing the settled value just moves the bug somewhere quieter.
 */
export function useDebounced<T>(value: T, delayMs: number): T {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delayMs)
    return () => clearTimeout(timer)
  }, [value, delayMs])
  return settled
}
