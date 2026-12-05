import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import styles from './Tooltip.module.css'

export interface TipState {
  content: ReactNode
  x: number
  y: number
}

/** Floating tooltip card at a viewport position (used by useTooltip). */
export function TooltipCard({ content, x, y }: TipState) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: x + 16, top: y + 16 })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const w = el.offsetWidth
    const h = el.offsetHeight
    const vw = window.innerWidth
    const vh = window.innerHeight
    let left = x + 16
    let top = y + 18
    if (left + w > vw - 12) left = Math.max(12, x - w - 16)
    if (top + h > vh - 12) top = Math.max(12, y - h - 14)
    setPos({ left, top })
  }, [x, y, content])
  return createPortal(
    <div ref={ref} className={styles.tip} style={pos} role="tooltip">
      {content}
    </div>,
    document.body,
  )
}

/** Standard tooltip body: title + key/value rows. */
export function TipBody({ title, swatch, rows }: { title: ReactNode; swatch?: string; rows: Array<[ReactNode, ReactNode]> }) {
  return (
    <>
      <div className={styles.title}>
        {swatch && <span className={styles.swatch} style={{ background: swatch }} />}
        <span>{title}</span>
      </div>
      <dl className={styles.rows}>
        {rows.map(([k, v], i) => (
          <div key={i} className={styles.row}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </>
  )
}
