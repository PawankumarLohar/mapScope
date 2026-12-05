import { ChevronDown, ChevronUp } from 'lucide-react'
import type { ReactNode } from 'react'
import type { SortDir } from '../lib/useSort.ts'

/** Sortable table header cell. */
export function SortTh<K extends string>({
  k,
  sort,
  children,
  right,
  defaultDir = 'desc',
  width,
}: {
  k: K
  sort: { key: K; dir: SortDir; toggle: (k: K, d?: SortDir) => void }
  children: ReactNode
  right?: boolean
  defaultDir?: SortDir
  width?: number | string
}) {
  const active = sort.key === k
  return (
    <th
      className={right ? 'r' : undefined}
      style={{ width, cursor: 'pointer' }}
      aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
      onClick={() => sort.toggle(k, defaultDir)}
    >
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, color: active ? 'var(--label)' : undefined }}>
        {children}
        {active ? sort.dir === 'asc' ? <ChevronUp size={12} /> : <ChevronDown size={12} /> : null}
      </span>
    </th>
  )
}
