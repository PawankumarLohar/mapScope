import type { AddressSpace, SectionKind } from '../../core/index.ts'
import { kindInk, kindLabel } from '../lib/colors.ts'
import { formatSize } from '../lib/format.ts'
import styles from './KindLegend.module.css'

export interface LegendItem {
  kind: SectionKind | 'free'
  value?: number
  /** Override the default label (KIND_INFO[kind].label / "Free"). */
  label?: string
}

/** Dots + labels + sizes, wrapping horizontally (like the legend under a storage bar). */
export function KindLegend({ items, space, className }: { items: LegendItem[]; space?: AddressSpace; className?: string }) {
  return (
    <ul className={`${styles.legend} ${className ?? ''}`}>
      {items.map((it) => (
        <li key={it.kind + (it.label ?? '')} className={styles.item}>
          <span className={styles.dot} style={{ background: it.kind === 'free' ? 'var(--fill-strong)' : kindInk(it.kind) }} />
          <span className={styles.label}>{it.label ?? kindLabel(it.kind)}</span>
          {it.value !== undefined && <span className={`${styles.value} num`}>{formatSize(it.value, space)}</span>}
        </li>
      ))}
    </ul>
  )
}
