import { Moon, Sun, FolderOpen, X } from 'lucide-react'
import { VIEWS, VIEW_LABEL, resolvedTheme, useApp } from '../store.ts'
import { Logo } from './Logo.tsx'
import { ExportMenu } from './ExportMenu.tsx'
import { useFilePicker } from '../lib/useFilePicker.tsx'
import styles from './GlobalNav.module.css'


export function GlobalNav() {
  const doc = useApp((s) => s.doc)
  const view = useApp((s) => s.view)
  const theme = useApp((s) => s.theme)
  const setView = useApp((s) => s.setView)
  const setTheme = useApp((s) => s.setTheme)
  const openFile = useApp((s) => s.openFile)
  const closeDocument = useApp((s) => s.closeDocument)
  const picker = useFilePicker((f) => void openFile(f))
  /* light ↔ dark toggle; the icon shows what a click switches to */
  const dark = resolvedTheme(theme) === 'dark'
  const ThemeIcon = dark ? Sun : Moon
  const themeLabel = dark ? 'Switch to light theme' : 'Switch to dark theme'

  return (
    <>
      <header className={styles.global}>
        <div className={`container ${styles.globalInner}`}>
          <button className={styles.brand} onClick={closeDocument} aria-label="MapScope home">
            <Logo size={20} />
            <span>MapScope</span>
          </button>
          <div className="spacer" />
          <button className={`btn btn-plain ${styles.navAction}`} onClick={picker.open}>
            <FolderOpen size={15} strokeWidth={1.8} />
            Open map…
          </button>
          <button className="btn btn-icon" onClick={() => setTheme(dark ? 'light' : 'dark')} aria-label={themeLabel} title={themeLabel}>
            <ThemeIcon size={17} strokeWidth={1.8} />
          </button>
          {picker.input}
        </div>
      </header>

      {doc && (
        <nav className={styles.local} aria-label="Analysis views">
          <div className={`container ${styles.localInner}`}>
            <div className={styles.docTitle}>
              <span className={styles.fileName} title={doc.fileName}>
                {doc.fileName}
              </span>
              <span className={styles.formatName}>{doc.map.format.name}</span>
              <button className={`btn btn-icon ${styles.close}`} onClick={closeDocument} aria-label="Close file" title="Close file">
                <X size={14} strokeWidth={2} />
              </button>
            </div>
            <div className={styles.tabs} role="tablist">
              {VIEWS.map((v) => (
                <button
                  key={v}
                  role="tab"
                  aria-selected={view === v}
                  className={view === v ? styles.tabActive : styles.tab}
                  onClick={() => setView(v)}
                >
                  {VIEW_LABEL[v]}
                </button>
              ))}
            </div>
            <ExportMenu />
          </div>
        </nav>
      )}
    </>
  )
}
