import type { SectionKind } from '../../core/index.ts'
import { kindFill, kindInk } from '../lib/colors.ts'
import styles from './UsageBar.module.css'

export interface UsageSegment {
  kind: SectionKind | 'free'
  value: number
  /** Tooltip text (native title). */
  title?: string
}

export interface UsageBarProps {
  segments: UsageSegment[]
  /** Capacity the bar represents; segments beyond it are scaled down to fit. */
  total: number
  /** Bar height in px (default 10). */
  height?: number
  /** Use strong inks instead of pastel fills (better on white cards at small heights). */
  ink?: boolean
  className?: string
  'aria-label'?: string
}

/**
 * macOS-storage-style meter: coloured segments by memory kind on a neutral
 * track, 1px gaps, fully rounded ends. The unused remainder shows the track.
 */
export function UsageBar({ segments, total, height = 10, ink = true, className, ...rest }: UsageBarProps) {
  const used = segments.reduce((n, s) => n + Math.max(0, s.value), 0)
  const denom = Math.max(total, used, 1)
  return (
    <div
      className={`${styles.bar} ${className ?? ''}`}
      style={{ height, borderRadius: height / 2 }}
      role="meter"
      aria-valuemin={0}
      aria-valuemax={denom}
      aria-valuenow={used}
      aria-label={rest['aria-label']}
    >
      {segments
        .filter((s) => s.value > 0)
        .map((s, i) => (
          <span
            key={i}
            className={styles.seg}
            title={s.title}
            style={{
              width: `${(s.value / denom) * 100}%`,
              background: s.kind === 'free' ? 'transparent' : ink ? kindInk(s.kind) : kindFill(s.kind),
            }}
          />
        ))}
    </div>
  )
}
