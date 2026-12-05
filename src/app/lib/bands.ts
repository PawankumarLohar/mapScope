/**
 * Band model for the vertical memory diagram, plus the pure layout maths.
 * No React here so it can be unit-tested.
 */
import { KIND_INFO, TEXTBOOK_ORDER, sectionRuns, type Analysis, type LinkMap, type Overrides, type RegionUsage, type SectionKind } from '../../core/index.ts'

export type BandKind = SectionKind | 'free'

/** Where a memory segment lives: its main region and the addresses it covers there (inclusive). */
export interface Span {
  start: number
  end: number
  space: string
  region?: string
}

export interface Band {
  key: string
  kind: BandKind
  /** Main label: section name or segment name. */
  label: string
  /** Start address (address units of the space) of a region band. */
  start?: number
  /** Address range of a segment band (computed from the map). */
  span?: Span
  size: number
  /** Size in bytes (for display when the band spans spaces). */
  bytes: number
  /** Section index when the band is (part of) one section. */
  section?: number
  /** "load" = initializer image stored in non-volatile memory. */
  role?: 'run' | 'load'
  /** Number of sections aggregated (segment bands). */
  sections?: number
}

export type ScaleMode = 'proportional' | 'balanced' | 'uniform'

export interface LaidBand extends Band {
  y: number
  h: number
}

/** Segment names in title case, as printed in OS/architecture books. */
export const SEGMENT_LABEL: Record<BandKind, string> = {
  vectors: 'Vector Table',
  code: 'Text (Read Only)',
  rodata: 'Read-Only Data',
  config: 'Configuration',
  eeprom: 'EEPROM Data',
  other: 'Other',
  data: 'Initialized Data',
  bss: 'Uninitialized Data (BSS)',
  noinit: 'No-Init Data',
  heap: 'Heap',
  stack: 'Stack',
  debug: 'Debug',
  free: 'Unallocated Memory',
}

/** Kinds grouped under the "code" brace in the segment diagram. */
export const CODE_KINDS: ReadonlySet<BandKind> = new Set(['vectors', 'code', 'rodata'])

function bytesPerUnit(map: LinkMap, space: string): number {
  return map.spaces.find((s) => s.id === space)?.bytesPerUnit ?? 1
}

/**
 * The program as memory segments: text, read-only data, initialized data,
 * BSS, heap, stack and the unallocated RAM. Each segment's size is the total
 * over the program (in bytes); its address range is taken from the region
 * that holds most of it. Bands are ordered by real address (address space
 * first, low addresses at the bottom), so the column reads like the chip's
 * memory map.
 */
export function segmentBands(map: LinkMap, analysis: Analysis, overrides: Overrides = {}): Band[] {
  interface Group {
    units: number
    lo: number
    hi: number
    space: string
    region?: string
  }
  const acc = new Map<SectionKind, { bytes: number; sections: Set<number>; groups: Map<string, Group> }>()
  map.sections.forEach((s, i) => {
    const bpu = bytesPerUnit(map, s.space)
    for (const r of sectionRuns(map, i, overrides)) {
      if (r.alloc === 'noalloc' || r.kind === 'debug' || r.size <= 0) continue
      let a = acc.get(r.kind)
      if (!a) {
        a = { bytes: 0, sections: new Set(), groups: new Map() }
        acc.set(r.kind, a)
      }
      a.bytes += r.size * bpu
      a.sections.add(i)
      const key = `${s.space}|${s.region ?? ''}`
      const g = a.groups.get(key) ?? { units: 0, lo: Infinity, hi: -Infinity, space: s.space, region: s.region }
      g.units += r.size
      g.lo = Math.min(g.lo, r.start)
      g.hi = Math.max(g.hi, r.start + r.size - 1)
      a.groups.set(key, g)
    }
  })
  const dominant = (groups: Map<string, Group>): Span | undefined => {
    let best: Group | undefined
    for (const g of groups.values()) if (!best || g.units > best.units) best = g
    return best && Number.isFinite(best.lo) ? { start: best.lo, end: best.hi, space: best.space, region: best.region } : undefined
  }

  const bands: Band[] = []
  for (const kind of TEXTBOOK_ORDER) {
    const a = acc.get(kind)
    if (!a || a.bytes <= 0) continue
    bands.push({ key: `seg:${kind}`, kind, label: SEGMENT_LABEL[kind], size: a.bytes, bytes: a.bytes, sections: a.sections.size, span: dominant(a.groups) })
  }

  /* unallocated RAM: the largest free gap of the RAM region that holds the stack (else the roomiest RAM region) */
  const rams = analysis.regions.filter((r) => r.kind === 'ram' && !r.region.synthetic && (r.free ?? 0) > 0)
  const stackRegion = bands.find((b) => b.kind === 'stack')?.span?.region
  const ram = rams.find((r) => r.region.name === stackRegion) ?? [...rams].sort((x, y) => (y.free ?? 0) - (x.free ?? 0))[0]
  if (ram) {
    const gap = [...ram.gaps].sort((x, y) => y.size - x.size)[0]
    if (gap && gap.size > 0) {
      const bytes = gap.size * bytesPerUnit(map, ram.region.space)
      bands.push({
        key: 'seg:free',
        kind: 'free',
        label: SEGMENT_LABEL.free,
        size: bytes,
        bytes,
        span: { start: gap.start, end: gap.start + gap.size - 1, space: ram.region.space, region: ram.region.name },
      })
    }
  }

  /* real address order: address space, then address (classic order breaks ties) */
  const spaceIndex = (id: string | undefined) => Math.max(0, map.spaces.findIndex((s) => s.id === id))
  const classic = (k: BandKind) => (k === 'free' ? TEXTBOOK_ORDER.indexOf('stack') - 0.5 : TEXTBOOK_ORDER.indexOf(k))
  return bands.sort(
    (a, b) =>
      spaceIndex(a.span?.space) - spaceIndex(b.span?.space) ||
      (a.span?.start ?? 0) - (b.span?.start ?? 0) ||
      classic(a.kind) - classic(b.kind),
  )
}

/**
 * Bands of one memory region in address order (bottom = low address),
 * including gaps (free) and initializer images (role "load").
 */
export function regionBands(map: LinkMap, usage: RegionUsage): Band[] {
  const bpu = bytesPerUnit(map, usage.region.space)
  const items: Band[] = []
  usage.placements.forEach((p, i) => {
    if (p.size <= 0) return
    items.push({
      key: `p:${i}:${p.section}:${p.start}`,
      kind: p.kind,
      label: p.role === 'load' ? `${p.name} (init image)` : p.name,
      start: p.start,
      size: p.size,
      bytes: p.size * bpu,
      section: p.section,
      role: p.role,
    })
  })
  usage.gaps.forEach((g, i) => {
    if (g.size <= 0) return
    items.push({ key: `g:${i}:${g.start}`, kind: 'free', label: 'Free', start: g.start, size: g.size, bytes: g.size * bpu })
  })
  items.sort((a, b) => (a.start ?? 0) - (b.start ?? 0) || (a.kind === 'free' ? 1 : 0) - (b.kind === 'free' ? 1 : 0))
  return items
}

/** Merge adjacent tiny non-free bands so dense regions stay readable. */
export function mergeTinyBands(bands: Band[], minFraction: number, total: number): Band[] {
  if (bands.length < 40) return bands
  const out: Band[] = []
  let acc = null as Band | null
  let count = 0
  const flush = () => {
    if (!acc) return
    out.push(count > 1 ? { ...acc, label: `${count} small sections`, kind: 'other', section: undefined, role: undefined } : acc)
    acc = null
    count = 0
  }
  for (const b of bands) {
    const tiny = b.kind !== 'free' && b.size / Math.max(1, total) < minFraction
    if (!tiny) {
      flush()
      out.push(b)
      continue
    }
    if (acc && acc.start !== undefined && b.start !== undefined && acc.start + acc.size === b.start) {
      acc = { ...acc, size: acc.size + b.size, bytes: acc.bytes + b.bytes, key: `${acc.key}+` }
      count++
    } else {
      flush()
      acc = b
      count = 1
    }
  }
  flush()
  return out
}

/** Weight of a band for a scale mode. */
function weight(size: number, mode: ScaleMode): number {
  if (mode === 'uniform') return 1
  if (mode === 'balanced') return Math.sqrt(Math.max(size, 1))
  return Math.max(size, 0)
}

/**
 * Distribute `total` pixels over the bands (bottom → top) with a minimum
 * height per band ("water filling": bands below the minimum are pinned and
 * the rest share what is left in proportion to their weight). Returns bands
 * with y measured from the top of the column (top band first in y order).
 */
export function layoutBands(bands: Band[], mode: ScaleMode, total: number, minHeight: number): LaidBand[] {
  const n = bands.length
  if (n === 0) return []
  const min = Math.min(minHeight, total / n)
  const w = bands.map((b) => weight(b.size, mode))
  const pinned = new Array<boolean>(n).fill(false)
  const h = new Array<number>(n).fill(0)
  for (let iter = 0; iter < n + 1; iter++) {
    let free = total
    let sum = 0
    for (let i = 0; i < n; i++) {
      if (pinned[i]) free -= min
      else sum += w[i]
    }
    let changed = false
    for (let i = 0; i < n; i++) {
      if (pinned[i]) {
        h[i] = min
        continue
      }
      h[i] = sum > 0 ? (free * w[i]) / sum : free / Math.max(1, n)
      if (h[i] < min) {
        pinned[i] = true
        changed = true
      }
    }
    if (!changed) break
  }
  // y from the top: last band (highest address) is at the top.
  const out: LaidBand[] = []
  let y = 0
  for (let i = n - 1; i >= 0; i--) {
    out.push({ ...bands[i], y, h: h[i] })
    y += h[i]
  }
  return out
}

export function describeKind(kind: BandKind): string {
  return kind === 'free' ? 'Space not used by any section. Available for growth (heap, stack or future code).' : KIND_INFO[kind].description
}

/** Regions this small (config words, single vectors, reset slots) are listed compactly instead of drawn. */
export function isSmallRegion(length: number, synthetic?: boolean): boolean {
  return !synthetic && length > 0 && length <= 64
}
