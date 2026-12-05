/**
 * Build-to-build comparison of two analysed maps ("before" = baseline,
 * "after" = current). Pure and framework-free.
 */
import { baseName } from './util.ts'
import type { Analysis, LinkMap, RegionUsage, SizeSummary } from './model.ts'

export type DiffStatus = 'added' | 'removed' | 'changed' | 'same'

export interface DiffEntry {
  key: string
  name: string
  /** Secondary label (object file, section, region …). */
  detail?: string
  before: number | null
  after: number | null
  delta: number
  status: DiffStatus
}

export interface RegionDiff {
  name: string
  before: RegionUsage | null
  after: RegionUsage | null
  /** Change in used address units. */
  delta: number
}

export interface MapDiff {
  size: { before: SizeSummary; after: SizeSummary }
  regions: RegionDiff[]
  sections: DiffEntry[]
  symbols: DiffEntry[]
  modules: DiffEntry[]
}

function status(before: number | null, after: number | null): DiffStatus {
  if (before === null) return 'added'
  if (after === null) return 'removed'
  return before === after ? 'same' : 'changed'
}

/** Join two keyed value maps into sorted diff entries (largest |delta| first, then name). */
function join(
  before: Map<string, { name: string; detail?: string; value: number }>,
  after: Map<string, { name: string; detail?: string; value: number }>,
): DiffEntry[] {
  const out: DiffEntry[] = []
  const keys = new Set([...before.keys(), ...after.keys()])
  for (const key of keys) {
    const b = before.get(key)
    const a = after.get(key)
    const bv = b ? b.value : null
    const av = a ? a.value : null
    out.push({
      key,
      name: (a ?? b)!.name,
      detail: (a ?? b)!.detail,
      before: bv,
      after: av,
      delta: (av ?? 0) - (bv ?? 0),
      status: status(bv, av),
    })
  }
  return out.sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta) || x.name.localeCompare(y.name))
}

/** Keyed map with duplicate keys disambiguated by occurrence ("name", "name#2" …). */
function keyed<T>(items: T[], key: (t: T) => string, value: (t: T) => { name: string; detail?: string; value: number }) {
  const m = new Map<string, { name: string; detail?: string; value: number }>()
  const seen = new Map<string, number>()
  for (const it of items) {
    const k = key(it)
    const n = (seen.get(k) ?? 0) + 1
    seen.set(k, n)
    m.set(n === 1 ? k : `${k}#${n}`, value(it))
  }
  return m
}

function sectionMap(map: LinkMap) {
  return keyed(
    map.sections.filter((s) => s.alloc !== 'noalloc'),
    (s) => `${s.space}:${s.name}`,
    (s) => ({ name: s.name, detail: s.region, value: s.size }),
  )
}

function symbolMap(map: LinkMap) {
  const m = new Map<string, { name: string; detail?: string; value: number }>()
  for (const s of map.symbols) {
    if (s.linkerGenerated || s.size === undefined) continue
    const obj = s.object ? baseName(s.object) : ''
    // Locals with the same name in different files are different symbols.
    const key = s.binding === 'local' ? `${s.name}@${obj}` : s.name
    const cur = m.get(key)
    if (cur) cur.value += s.size
    else m.set(key, { name: s.name, detail: obj || undefined, value: s.size })
  }
  return m
}

function moduleMap(a: Analysis) {
  const m = new Map<string, { name: string; detail?: string; value: number }>()
  for (const mod of a.modules) {
    const lib = mod.library ? baseName(mod.library) : ''
    const key = `${lib}|${mod.name}`
    const cur = m.get(key)
    if (cur) cur.value += mod.total
    else m.set(key, { name: mod.name, detail: lib || undefined, value: mod.total })
  }
  return m
}

export function diffMaps(beforeMap: LinkMap, before: Analysis, afterMap: LinkMap, after: Analysis): MapDiff {
  const regions: RegionDiff[] = []
  const names = new Set([...before.regions.map((r) => r.region.name), ...after.regions.map((r) => r.region.name)])
  for (const name of names) {
    const b = before.regions.find((r) => r.region.name === name) ?? null
    const a = after.regions.find((r) => r.region.name === name) ?? null
    regions.push({ name, before: b, after: a, delta: (a?.used ?? 0) - (b?.used ?? 0) })
  }
  return {
    size: { before: before.size, after: after.size },
    regions,
    sections: join(sectionMap(beforeMap), sectionMap(afterMap)),
    symbols: join(symbolMap(beforeMap), symbolMap(afterMap)),
    modules: join(moduleMap(before), moduleMap(after)),
  }
}
