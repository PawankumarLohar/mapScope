import { useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import styles from './Sheet.module.css'

/**
 * Right-hand detail panel (inspector). Closes on Escape, backdrop click or the
 * close button; focus moves into the panel when it opens and back afterwards.
 */
export function Sheet({
  open,
  onClose,
  title,
  subtitle,
  accent,
  children,
  width = 520,
}: {
  open: boolean
  onClose: () => void
  title: ReactNode
  subtitle?: ReactNode
  /** Colour of the small swatch next to the title (e.g. kind colour). */
  accent?: string
  children: ReactNode
  width?: number
}) {
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const previous = document.activeElement as HTMLElement | null
    panel.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    addEventListener('keydown', onKey)
    return () => {
      removeEventListener('keydown', onKey)
      previous?.focus?.()
    }
  }, [open, onClose])

  if (!open) return null
  return createPortal(
    <div className={styles.root}>
      <div className={styles.backdrop} onClick={onClose} />
      <aside
        ref={panel}
        className={styles.panel}
        style={{ width: `min(${width}px, 100vw)` }}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
      >
        <header className={styles.head}>
          <div className={styles.titles}>
            <div className={styles.title}>
              {accent && <span className={styles.swatch} style={{ background: accent }} />}
              <span>{title}</span>
            </div>
            {subtitle && <div className={styles.subtitle}>{subtitle}</div>}
          </div>
          <button type="button" className="btn btn-icon" onClick={onClose} aria-label="Close">
            <X size={17} />
          </button>
        </header>
        <div className={`${styles.body} scroll-thin`}>{children}</div>
      </aside>
    </div>,
    document.body,
  )
}
