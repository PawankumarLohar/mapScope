import type { SectionKind } from '../../core/index.ts'

/** What the inspector sheet shows: one section, or all sections of a memory kind. */
export type DetailTarget = { type: 'section'; index: number } | { type: 'kind'; kind: SectionKind }

/** Stable React key for a target (remounts the sheet when the target changes). */
export function detailKey(t: DetailTarget | null): string {
  if (!t) return 'none'
  return t.type === 'section' ? `s${t.index}` : `k${t.kind}`
}
