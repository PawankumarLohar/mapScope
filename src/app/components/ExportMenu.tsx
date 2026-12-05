import { useEffect, useRef, useState } from 'react'
import { Share } from 'lucide-react'
import { useDoc } from '../store.ts'
import { analysisJson, baseFileName, download, markdownReport, modulesCsv, sectionsCsv, symbolsCsv } from '../lib/export.ts'
import styles from './ExportMenu.module.css'

/** "Export" pop-up menu in the local navigation bar. */
export function ExportMenu() {
  const doc = useDoc()
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    addEventListener('mousedown', onDown)
    addEventListener('keydown', onKey)
    return () => {
      removeEventListener('mousedown', onDown)
      removeEventListener('keydown', onKey)
    }
  }, [open])

  const base = baseFileName(doc)
  const items: Array<{ label: string; hint: string; run: () => void }> = [
    { label: 'Report', hint: 'Markdown', run: () => download(`${base}-memory.md`, markdownReport(doc), 'text/markdown') },
    { label: 'Sections', hint: 'CSV', run: () => download(`${base}-sections.csv`, sectionsCsv(doc), 'text/csv') },
    { label: 'Symbols', hint: 'CSV', run: () => download(`${base}-symbols.csv`, symbolsCsv(doc), 'text/csv') },
    { label: 'Modules', hint: 'CSV', run: () => download(`${base}-modules.csv`, modulesCsv(doc), 'text/csv') },
    { label: 'Full analysis', hint: 'JSON', run: () => download(`${base}-mapscope.json`, analysisJson(doc), 'application/json') },
  ]

  return (
    <div className={styles.root} ref={root}>
      <button type="button" className={`btn btn-plain ${styles.trigger}`} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Share size={14} strokeWidth={1.9} />
        Export
      </button>
      {open && (
        <div className={styles.menu} role="menu">
          {items.map((it) => (
            <button
              key={it.label}
              type="button"
              role="menuitem"
              className={styles.item}
              onClick={() => {
                it.run()
                setOpen(false)
              }}
            >
              <span>{it.label}</span>
              <span className={styles.hint}>{it.hint}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
