/**
 * Global UI state (zustand). Views read the loaded document from here and
 * never parse anything themselves.
 */
import { create } from 'zustand'
import { analyze, type AllocType, type Analysis, type LinkMap, type Overrides, type RegionKind, type SectionKind } from '../core/index.ts'
import { parseInBackground } from '../worker/client.ts'

export const VIEWS = ['overview', 'memory', 'sections', 'symbols', 'modules', 'compare'] as const
export type ViewId = (typeof VIEWS)[number]

export const VIEW_LABEL: Record<ViewId, string> = {
  overview: 'Overview',
  memory: 'Memory',
  sections: 'Sections',
  symbols: 'Symbols',
  modules: 'Modules',
  compare: 'Compare',
}

export type Theme = 'light' | 'dark' | 'system'

/** One loaded map file. */
export interface MapDocument {
  /** Unique per load. */
  id: number
  fileName: string
  map: LinkMap
  analysis: Analysis
  overrides: Overrides
  parseMs: number
  /** Set when the document came from the built-in examples. */
  sampleId?: string
}

/** Cross-view selection: e.g. clicking a band in the memory diagram selects a section. */
export interface Selection {
  section?: number
  symbol?: string
  object?: string
  region?: string
}

export type DocSlot = 'primary' | 'baseline'

interface AppState {
  doc: MapDocument | null
  baseline: MapDocument | null
  status: 'idle' | 'parsing' | 'error'
  /** Which slot the in-flight parse targets. */
  parsingSlot: DocSlot | null
  parsingName: string | null
  progress: number
  error: string | null
  view: ViewId
  theme: Theme
  selection: Selection | null

  openFile(file: File, slot?: DocSlot): Promise<void>
  openText(text: string, fileName: string, slot?: DocSlot, sampleId?: string): Promise<void>
  setSectionOverride(section: number, patch: { kind?: SectionKind; alloc?: AllocType } | null): void
  setRegionOverride(region: string, patch: { length?: number; kind?: RegionKind } | null): void
  resetOverrides(): void
  setView(view: ViewId): void
  setTheme(theme: Theme): void
  select(selection: Selection | null): void
  dismissError(): void
  closeDocument(): void
  clearBaseline(): void
}

let nextDocId = 1

const THEME_KEY = 'mapscope.theme'

function readTheme(): Theme {
  try {
    const t = localStorage.getItem(THEME_KEY)
    if (t === 'light' || t === 'dark' || t === 'system') return t
  } catch {
    /* storage unavailable */
  }
  /* white by default; dark only when the user picks it */
  return 'light'
}

export function resolvedTheme(theme: Theme): 'light' | 'dark' {
  if (theme !== 'system') return theme
  return typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function applyTheme(theme: Theme): void {
  document.documentElement.setAttribute('data-theme', resolvedTheme(theme))
}

function viewFromHash(): ViewId {
  const h = typeof location !== 'undefined' ? location.hash.replace(/^#\/?/, '') : ''
  return (VIEWS as readonly string[]).includes(h) ? (h as ViewId) : 'overview'
}

function withOverrides(doc: MapDocument, overrides: Overrides): MapDocument {
  return { ...doc, overrides, analysis: analyze(doc.map, overrides) }
}

export const useApp = create<AppState>((set, get) => ({
  doc: null,
  baseline: null,
  status: 'idle',
  parsingSlot: null,
  parsingName: null,
  progress: 0,
  error: null,
  view: viewFromHash(),
  theme: readTheme(),
  selection: null,

  async openFile(file, slot = 'primary') {
    const text = await file.text()
    await get().openText(text, file.name, slot)
  },

  async openText(text, fileName, slot = 'primary', sampleId) {
    set({ status: 'parsing', parsingSlot: slot, parsingName: fileName, progress: 0, error: null })
    try {
      const out = await parseInBackground(text, fileName, { onProgress: (f) => set({ progress: f }) })
      const doc: MapDocument = {
        id: nextDocId++,
        fileName,
        map: out.map,
        analysis: out.analysis,
        overrides: {},
        parseMs: out.ms,
        sampleId,
      }
      if (slot === 'primary') {
        set({ doc, status: 'idle', parsingSlot: null, parsingName: null, progress: 1, selection: null })
        if (get().view === 'compare' && !get().baseline) get().setView('overview')
      } else {
        set({ baseline: doc, status: 'idle', parsingSlot: null, parsingName: null, progress: 1 })
      }
    } catch (e) {
      set({
        status: 'error',
        parsingSlot: null,
        parsingName: null,
        error: `${fileName}: ${e instanceof Error ? e.message : String(e)}`,
      })
    }
  },

  setSectionOverride(section, patch) {
    const doc = get().doc
    if (!doc) return
    const sections = { ...(doc.overrides.sections ?? {}) }
    if (patch && (patch.kind || patch.alloc)) sections[section] = { ...sections[section], ...patch }
    else delete sections[section]
    set({ doc: withOverrides(doc, { ...doc.overrides, sections }) })
  },

  setRegionOverride(region, patch) {
    const doc = get().doc
    if (!doc) return
    const regions = { ...(doc.overrides.regions ?? {}) }
    if (patch && (patch.length !== undefined || patch.kind)) regions[region] = { ...regions[region], ...patch }
    else delete regions[region]
    set({ doc: withOverrides(doc, { ...doc.overrides, regions }) })
  },

  resetOverrides() {
    const doc = get().doc
    if (doc) set({ doc: withOverrides(doc, {}) })
  },

  setView(view) {
    set({ view })
    const hash = `#/${view}`
    if (typeof location !== 'undefined' && location.hash !== hash) history.replaceState(null, '', hash)
  },

  setTheme(theme) {
    try {
      localStorage.setItem(THEME_KEY, theme)
    } catch {
      /* ignore */
    }
    applyTheme(theme)
    set({ theme })
  },

  select(selection) {
    set({ selection })
  },

  dismissError() {
    set({ error: null, status: get().status === 'error' ? 'idle' : get().status })
  },

  closeDocument() {
    set({ doc: null, baseline: null, selection: null, status: 'idle', error: null })
    if (typeof location !== 'undefined') history.replaceState(null, '', location.pathname + location.search)
  },

  clearBaseline() {
    set({ baseline: null })
  },
}))

/** Convenience hook: the loaded document (throws if used outside a loaded state). */
export function useDoc(): MapDocument {
  const doc = useApp((s) => s.doc)
  if (!doc) throw new Error('useDoc() used without a loaded document')
  return doc
}
