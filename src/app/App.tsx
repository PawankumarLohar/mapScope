import { lazy, Suspense, useEffect, useState, type ComponentType } from 'react'
import { AlertCircle, X } from 'lucide-react'
import { GlobalNav } from './components/GlobalNav.tsx'
import { VIEWS, useApp, type ViewId } from './store.ts'
import { Landing } from './views/Landing/Landing.tsx'
import styles from './App.module.css'

/* Views are code-split: each loads on first use. */
const VIEW_COMPONENT: Record<ViewId, ComponentType> = {
  overview: lazy(() => import('./views/Overview/OverviewView.tsx').then((m) => ({ default: m.OverviewView }))),
  memory: lazy(() => import('./views/Memory/MemoryView.tsx').then((m) => ({ default: m.MemoryView }))),
  sections: lazy(() => import('./views/Sections/SectionsView.tsx').then((m) => ({ default: m.SectionsView }))),
  symbols: lazy(() => import('./views/Symbols/SymbolsView.tsx').then((m) => ({ default: m.SymbolsView }))),
  modules: lazy(() => import('./views/Modules/ModulesView.tsx').then((m) => ({ default: m.ModulesView }))),
  compare: lazy(() => import('./views/Compare/CompareView.tsx').then((m) => ({ default: m.CompareView }))),
}

/** Keep the view in sync with the URL hash (#/memory …) so back/forward and reloads work. */
function useHashRouting() {
  const setView = useApp((s) => s.setView)
  useEffect(() => {
    const onHash = () => {
      const h = location.hash.replace(/^#\/?/, '')
      if ((VIEWS as readonly string[]).includes(h)) setView(h as ViewId)
    }
    addEventListener('hashchange', onHash)
    return () => removeEventListener('hashchange', onHash)
  }, [setView])
}

/** Accept a dropped file anywhere in the window. */
function useWindowDrop(): boolean {
  const openFile = useApp((s) => s.openFile)
  const [dragging, setDragging] = useState(false)
  useEffect(() => {
    let depth = 0
    const hasFiles = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files')
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      depth++
      setDragging(true)
    }
    const over = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
    }
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return
      depth = Math.max(0, depth - 1)
      if (depth === 0) setDragging(false)
    }
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      depth = 0
      setDragging(false)
      /* views with their own drop targets (e.g. Compare) mark the event as handled */
      if ((e as DragEvent & { mapscopeHandled?: boolean }).mapscopeHandled) return
      const f = e.dataTransfer?.files?.[0]
      if (f) void openFile(f)
    }
    addEventListener('dragenter', enter)
    addEventListener('dragover', over)
    addEventListener('dragleave', leave)
    addEventListener('drop', drop)
    return () => {
      removeEventListener('dragenter', enter)
      removeEventListener('dragover', over)
      removeEventListener('dragleave', leave)
      removeEventListener('drop', drop)
    }
  }, [openFile])
  return dragging
}

export function App() {
  const doc = useApp((s) => s.doc)
  const view = useApp((s) => s.view)
  const status = useApp((s) => s.status)
  const parsingName = useApp((s) => s.parsingName)
  const progress = useApp((s) => s.progress)
  const error = useApp((s) => s.error)
  const dismissError = useApp((s) => s.dismissError)
  useHashRouting()
  const dragging = useWindowDrop()

  useEffect(() => {
    document.title = doc ? `${doc.fileName} — MapScope` : 'MapScope — Firmware Memory Analyzer'
  }, [doc])

  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [view, doc?.id])

  const View = VIEW_COMPONENT[view]

  return (
    <>
      <GlobalNav />
      <main className={styles.main}>
        {doc ? (
          <Suspense fallback={<div className={styles.viewLoading} />}>
            <View key={`${doc.id}:${view}`} />
          </Suspense>
        ) : (
          <Landing />
        )}
      </main>
      <footer className={styles.footer}>
        <div className="container">
          <p>
            MapScope analyzes linker map files entirely on your device — nothing is uploaded. Sizes use 1 KB = 1,024 bytes.
          </p>
        </div>
      </footer>

      {status === 'parsing' && (
        <div className={styles.parsing} role="status" aria-live="polite">
          <div className={styles.progressTrack}>
            <div className={styles.progressBar} style={{ transform: `scaleX(${Math.max(0.08, progress)})` }} />
          </div>
          <div className={styles.parsingPill}>
            <span className={styles.spinner} aria-hidden="true" />
            Analyzing {parsingName}…
          </div>
        </div>
      )}

      {dragging && (
        <div className={styles.dropOverlay} aria-hidden="true">
          <div className={styles.dropCard}>
            <div className="t-title2">Drop to analyze</div>
            <div className="t-callout c-secondary">Any linker .map file — GNU, LLVM, Keil, IAR, TI, MPLAB and more.</div>
          </div>
        </div>
      )}

      {error && (
        <div className={styles.toast} role="alert">
          <AlertCircle size={18} className={styles.toastIcon} />
          <div className={styles.toastText}>{error}</div>
          <button className="btn btn-icon" onClick={dismissError} aria-label="Dismiss">
            <X size={15} />
          </button>
        </div>
      )}
    </>
  )
}
