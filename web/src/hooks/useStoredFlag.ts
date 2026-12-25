import { useCallback, useState } from 'react'

/** An on/off preference kept in localStorage (`'1'` / `'0'`). */
export function useStoredFlag(key: string, fallback: boolean): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(() => {
    const stored = localStorage.getItem(key)
    return stored === null ? fallback : stored === '1'
  })
  const set = useCallback(
    (next: boolean) => {
      localStorage.setItem(key, next ? '1' : '0')
      setOn(next)
    },
    [key],
  )
  return [on, set]
}
