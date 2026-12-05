import { useState } from 'react'

export type SortDir = 'asc' | 'desc'

/** Column sort state: clicking the active column flips direction; a new column starts descending for numbers. */
export function useSort<K extends string>(initial: K, initialDir: SortDir = 'desc') {
  const [key, setKey] = useState<K>(initial)
  const [dir, setDir] = useState<SortDir>(initialDir)
  const toggle = (k: K, defaultDir: SortDir = 'desc') => {
    if (k === key) setDir(dir === 'asc' ? 'desc' : 'asc')
    else {
      setKey(k)
      setDir(defaultDir)
    }
  }
  return { key, dir, toggle, sign: dir === 'asc' ? 1 : -1 }
}
