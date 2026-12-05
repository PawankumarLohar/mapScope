/**
 * analyze(): derive everything the UI shows from a LinkMap.
 * Pure function of (map, overrides) — re-run it whenever the user overrides a
 * section's kind/alloc or a region's capacity.
 */
import { allocForKind } from './classify.ts'
import { findRegion } from './finalize.ts'
import { KIND_INFO } from './kinds.ts'
import type {
  AllocType,
  Analysis,
  Contribution,
  Gap,
  KindTotal,
  LibraryUsage,
  LinkMap,
  MemoryRegion,
  ModuleUsage,
  Overrides,
  Placement,
  RegionUsage,
  Section,
  SectionKind,
  SizeSummary,
  TotalCheck,
  TotalQuery,
} from './model.ts'

/** A same-kind run of a section (whole section when homogeneous). Runs tile the section exactly. */
export interface SectionRun {
  kind: SectionKind
  alloc: AllocType
  start: number
  size: number
  /** Image bytes of this run (load alloc only); honours section.loadSize. */
  image: number
  firstContribution?: number
  contributionCount?: number
}

export interface EffectiveSection {
  kind: SectionKind
  alloc: AllocType
  overridden: boolean
}

export function effectiveSection(map: LinkMap, index: number, overrides?: Overrides): EffectiveSection {
  const s = map.sections[index]
  const o = overrides?.sections?.[index]
  return { kind: o?.kind ?? s.kind, alloc: o?.alloc ?? s.alloc, overridden: !!(o?.kind || o?.alloc) }
}

export function contributionKind(c: Contribution, eff: EffectiveSection, overrideKind?: SectionKind): SectionKind {
  return overrideKind ?? c.kind ?? eff.kind
}

export function contributionAlloc(c: Contribution, eff: EffectiveSection, overrideAlloc?: AllocType): AllocType {
  if (overrideAlloc) return overrideAlloc
  if (c.alloc) return c.alloc
  if (c.kind && c.kind !== eff.kind) return allocForKind(c.kind)
  return eff.alloc
}

/** Split a section into consecutive same-kind runs that exactly tile [address, address+size). */
export function sectionRuns(map: LinkMap, index: number, overrides?: Overrides): SectionRun[] {
  const s = map.sections[index]
  const eff = effectiveSection(map, index, overrides)
  const o = overrides?.sections?.[index]
  const imageOf = (alloc: AllocType, size: number) => (alloc === 'load' ? size : 0)

  const cs = s.contributions
  const kinds = new Set<SectionKind>()
  for (const c of cs) if (!c.fill) kinds.add(contributionKind(c, eff, o?.kind))
  if (cs.length === 0 || kinds.size <= 1) {
    const kind = kinds.size === 1 ? [...kinds][0] : eff.kind
    const alloc = cs.length && kinds.size === 1 ? contributionAlloc(cs.find((c) => !c.fill) ?? cs[0], eff, o?.alloc) : eff.alloc
    return [
      {
        kind,
        alloc,
        start: s.address,
        size: s.size,
        image: alloc === 'load' ? (s.loadSize ?? s.size) : 0,
        firstContribution: cs.length ? 0 : undefined,
        contributionCount: cs.length || undefined,
      },
    ]
  }

  interface Building {
    kind: SectionKind
    alloc: AllocType
    first: number
    count: number
    startAddr: number
  }
  const runs: Building[] = []
  let pendingFill = 0
  cs.forEach((c, i) => {
    if (c.fill) {
      if (runs.length) runs[runs.length - 1].count++
      else pendingFill++
      return
    }
    const kind = contributionKind(c, eff, o?.kind)
    const alloc = contributionAlloc(c, eff, o?.alloc)
    const cur = runs[runs.length - 1]
    if (cur && cur.kind === kind && cur.alloc === alloc) {
      cur.count++
      return
    }
    runs.push({ kind, alloc, first: runs.length ? i : i - pendingFill, count: runs.length ? 1 : 1 + pendingFill, startAddr: c.address })
    pendingFill = 0
  })

  const end = s.address + s.size
  const out: SectionRun[] = runs.map((r, k) => {
    const start = k === 0 ? s.address : Math.max(s.address, Math.min(r.startAddr, end))
    const stop = k === runs.length - 1 ? end : Math.max(start, Math.min(runs[k + 1].startAddr, end))
    return { kind: r.kind, alloc: r.alloc, start, size: Math.max(0, stop - start), image: 0, firstContribution: r.first, contributionCount: r.count }
  })
  /* image bytes: honour an explicit loadSize (compressed RW data) by scaling load runs */
  const loadTotal = out.reduce((n, r) => n + (r.alloc === 'load' ? r.size : 0), 0)
  const target = s.loadSize ?? loadTotal
  for (const r of out) r.image = loadTotal > 0 ? (imageOf(r.alloc, r.size) * target) / loadTotal : 0
  return out
}

function bytesPerUnit(map: LinkMap, space: string): number {
  return map.spaces.find((s) => s.id === space)?.bytesPerUnit ?? 1
}

function add(rec: Partial<Record<SectionKind, number>>, kind: SectionKind, n: number): void {
  rec[kind] = (rec[kind] ?? 0) + n
}

function computeGaps(origin: number, end: number, placements: Placement[]): Gap[] {
  const gaps: Gap[] = []
  if (end <= origin) return gaps
  const ivs = placements
    .filter((p) => p.size > 0)
    .map((p) => [Math.max(origin, p.start), Math.min(end, p.start + p.size)] as const)
    .filter(([a, b]) => b > a)
    .sort((x, y) => x[0] - y[0])
  let cursor = origin
  for (const [a, b] of ivs) {
    if (a > cursor) gaps.push({ start: cursor, size: a - cursor })
    cursor = Math.max(cursor, b)
  }
  if (end > cursor) gaps.push({ start: cursor, size: end - cursor })
  return gaps
}

export function analyze(map: LinkMap, overrides: Overrides = {}): Analysis {
  const runsCache = map.sections.map((_, i) => sectionRuns(map, i, overrides))
  const effs = map.sections.map((_, i) => effectiveSection(map, i, overrides))

  /* ── regions ── */
  const usages: RegionUsage[] = map.regions.map((r) => {
    const ro = overrides.regions?.[r.name]
    const capacity = ro?.length ?? (r.synthetic ? 0 : r.length)
    return {
      region: r,
      kind: ro?.kind ?? r.kind ?? 'other',
      capacity,
      used: 0,
      usedRun: 0,
      usedLoad: 0,
      free: null,
      percent: null,
      byKind: {},
      placements: [],
      gaps: [],
      sections: [],
    }
  })
  const byName = new Map(usages.map((u) => [u.region.name, u]))
  const outside: RegionUsage = {
    region: { name: 'Outside declared regions', space: map.spaces[0]?.id ?? 'mem', origin: 0, length: 0, synthetic: true },
    kind: 'other',
    capacity: 0,
    used: 0,
    usedRun: 0,
    usedLoad: 0,
    free: null,
    percent: null,
    byKind: {},
    placements: [],
    gaps: [],
    sections: [],
  }
  const unplaced: number[] = []

  const regionFor = (s: Section, which: 'run' | 'load'): RegionUsage | undefined => {
    const named = which === 'run' ? s.region : s.loadRegion
    if (named && byName.has(named)) return byName.get(named)
    const space = which === 'run' ? s.space : (s.loadSpace ?? s.space)
    const addr = which === 'run' ? s.address : s.loadAddress!
    const r: MemoryRegion | undefined = findRegion(map.regions, space, addr)
    return r ? byName.get(r.name) : undefined
  }

  map.sections.forEach((s, i) => {
    const eff = effs[i]
    if (eff.alloc === 'noalloc' || s.size <= 0) return
    const runs = runsCache[i].filter((r) => r.alloc !== 'noalloc' && r.size > 0)
    if (!runs.length) return
    const runRegion = regionFor(s, 'run')
    const target = runRegion ?? outside
    if (!runRegion) unplaced.push(i)
    target.sections.push(i)
    const split = runs.length > 1
    for (const r of runs) {
      target.placements.push({
        section: i,
        firstContribution: r.firstContribution,
        contributionCount: r.contributionCount,
        name: split ? `${s.name} · ${KIND_INFO[r.kind].label}` : s.name,
        kind: r.kind,
        role: 'run',
        start: r.start,
        size: r.size,
      })
    }

    /* initializer image stored elsewhere (e.g. .data copy in flash) */
    const hasSeparateImage =
      s.loadAddress !== undefined && (s.loadAddress !== s.address || (s.loadSpace !== undefined && s.loadSpace !== s.space))
    const image = runs.reduce((n, r) => n + r.image, 0)
    if (hasSeparateImage && image > 0) {
      const lr = regionFor(s, 'load') ?? outside
      const loadKinds = runs.filter((r) => r.image > 0)
      const kind = loadKinds.length ? loadKinds.reduce((a, b) => (b.image > a.image ? b : a)).kind : eff.kind
      lr.placements.push({ section: i, name: s.name, kind, role: 'load', start: s.loadAddress!, size: Math.round(image) })
    }
  })

  const finishUsage = (u: RegionUsage) => {
    u.placements.sort((a, b) => a.start - b.start || b.size - a.size)
    for (const p of u.placements) {
      if (p.role === 'run') u.usedRun += p.size
      else u.usedLoad += p.size
      add(u.byKind, p.kind, p.size)
    }
    u.used = u.usedRun + u.usedLoad
    if (u.capacity > 0) {
      u.free = u.capacity - u.used
      u.percent = (u.used / u.capacity) * 100
      u.gaps = computeGaps(u.region.origin, u.region.origin + u.capacity, u.placements)
    } else if (u.placements.length) {
      const lo = Math.min(...u.placements.map((p) => p.start))
      const hi = Math.max(...u.placements.map((p) => p.start + p.size))
      u.gaps = computeGaps(lo, hi, u.placements)
    }
  }
  usages.forEach(finishUsage)
  finishUsage(outside)
  const regions = outside.placements.length ? [...usages, outside] : usages

  /* ── kind totals ── */
  const kindMap = new Map<string, KindTotal>()
  map.sections.forEach((s, i) => {
    const counted = new Set<SectionKind>()
    for (const r of runsCache[i]) {
      if (r.size <= 0 && r.image <= 0) continue
      const key = `${r.kind}|${s.space}`
      let t = kindMap.get(key)
      if (!t) {
        t = { kind: r.kind, space: s.space, size: 0, imageSize: 0, sections: 0 }
        kindMap.set(key, t)
      }
      t.size += r.size
      t.imageSize += r.image
      if (!counted.has(r.kind)) {
        t.sections++
        counted.add(r.kind)
      }
    }
  })
  const kindTotals = [...kindMap.values()].map((t) => ({ ...t, imageSize: Math.round(t.imageSize) }))

  /* ── size(1)-style summary (bytes) ── */
  const size: SizeSummary = { text: 0, data: 0, bss: 0, rom: 0, ram: 0 }
  map.sections.forEach((s, i) => {
    const bpu = bytesPerUnit(map, s.space)
    const runRegionKind = regionFor(s, 'run')?.kind
    for (const r of runsCache[i]) {
      if (r.alloc === 'noalloc' || r.kind === 'debug') continue
      const n = r.size * bpu
      const img = r.image * bpu
      if (r.alloc === 'nobits') size.bss += n
      else if (r.kind === 'data') {
        size.data += n
        /* the initializer lives in non-volatile memory only when there is a separate load image
           (or the section itself is in non-volatile memory); RAM sections without an LMA are not stored */
        const separateImage = s.loadAddress !== undefined && s.loadAddress !== s.address
        if (separateImage || runRegionKind !== 'ram') size.rom += img
      } else {
        size.text += n
        if (runRegionKind === 'ram' && s.loadAddress !== undefined && s.loadAddress !== s.address) {
          size.ram += n /* code/rodata copied to RAM at start-up */
          size.rom += img
        } else size.rom += n
      }
    }
  })
  size.ram += size.data + size.bss
  for (const k of Object.keys(size) as Array<keyof SizeSummary>) size[k] = Math.round(size[k])

  /* ── modules & libraries (bytes) ── */
  const modules = new Map<string, ModuleUsage>()
  const moduleFor = (object: string, name: string, library?: string): ModuleUsage => {
    let m = modules.get(object)
    if (!m) {
      m = { object, name, library, byKind: {}, rom: 0, ram: 0, total: 0, contributions: 0, symbols: 0 }
      modules.set(object, m)
    }
    return m
  }
  const account = (m: ModuleUsage, kind: SectionKind, alloc: AllocType, bytes: number) => {
    if (alloc === 'noalloc' || kind === 'debug') return
    add(m.byKind, kind, bytes)
    m.total += bytes
    if (kind === 'data') {
      m.rom += bytes
      m.ram += bytes
    } else if (alloc === 'nobits' || KIND_INFO[kind].ram) m.ram += bytes
    else m.rom += bytes
  }
  map.sections.forEach((s, i) => {
    const eff = effs[i]
    if (eff.alloc === 'noalloc') return
    const bpu = bytesPerUnit(map, s.space)
    const o = overrides.sections?.[i]
    if (!s.contributions.length) {
      if (s.size > 0) {
        const m = moduleFor('(linker)', '(linker reservations)', undefined)
        for (const r of runsCache[i]) account(m, r.kind, r.alloc, r.size * bpu)
        m.contributions++
      }
      return
    }
    let covered = 0
    for (const c of s.contributions) {
      covered += c.size
      if (c.size <= 0) continue
      const kind = contributionKind(c, eff, o?.kind)
      const alloc = contributionAlloc(c, eff, o?.alloc)
      const m = c.fill
        ? moduleFor('(fill)', '(alignment & padding)', undefined)
        : c.object
          ? moduleFor(c.object, baseNameOf(c.object), c.library)
          : moduleFor('(linker)', '(linker generated)', undefined)
      account(m, kind, alloc, c.size * bpu)
      m.contributions++
    }
    const rest = s.size - covered
    if (rest > 0) {
      const m = moduleFor('(fill)', '(alignment & padding)', undefined)
      account(m, eff.kind, eff.alloc, rest * bpu)
    }
  })
  for (const sym of map.symbols) {
    if (!sym.object) continue
    const m = modules.get(sym.object)
    if (m) m.symbols++
  }
  const moduleList = [...modules.values()].filter((m) => m.total > 0).sort((a, b) => b.total - a.total)

  const libs = new Map<string, LibraryUsage>()
  for (const m of moduleList) {
    const key = m.library ? baseNameOf(m.library) : m.object.startsWith('(') ? m.object : '(application)'
    let l = libs.get(key)
    if (!l) {
      l = { library: key, byKind: {}, rom: 0, ram: 0, total: 0, objects: 0 }
      libs.set(key, l)
    }
    for (const [k, v] of Object.entries(m.byKind)) add(l.byKind, k as SectionKind, v ?? 0)
    l.rom += m.rom
    l.ram += m.ram
    l.total += m.total
    l.objects++
  }
  const libraries = [...libs.values()].sort((a, b) => b.total - a.total)

  /* ── checks against toolchain-reported totals ── */
  const checks: TotalCheck[] = []
  for (const t of map.reportedTotals) {
    if (!t.query) continue
    const computed = Math.round(evaluateQuery(map, t.query, regions, runsCache))
    const tol = t.tolerance ?? 0
    checks.push({ key: t.key, label: t.label, reported: t.value, computed, unit: t.unit, ok: Math.abs(computed - t.value) <= tol })
  }
  for (const u of usages) {
    const rep = u.region.reportedUsed
    if (rep === undefined) continue
    if (map.reportedTotals.some((t) => t.query?.region === u.region.name && !t.query.kinds)) continue
    checks.push({
      key: `region.${u.region.name}.used`,
      label: `${u.region.name} used`,
      reported: rep,
      computed: u.used,
      unit: map.spaces.find((s) => s.id === u.region.space)?.unit === 'byte' ? 'bytes' : (map.spaces.find((s) => s.id === u.region.space)?.unit ?? 'bytes') + 's',
      /* linkers count alignment padding between sections as used; allow a few units of it */
      ok: Math.abs(rep - u.used) <= Math.max(16, u.placements.length * 8),
      note: rep !== u.used && Math.abs(rep - u.used) <= Math.max(16, u.placements.length * 8) ? 'Difference is alignment padding between sections' : undefined,
    })
  }

  return { regions, kindTotals, size, modules: moduleList, libraries, checks, unplaced }
}

/** Evaluate a TotalQuery against the model (address units of the matched sections). */
export function evaluateQuery(map: LinkMap, q: TotalQuery, regions: RegionUsage[], runsCache: SectionRun[][]): number {
  const kinds = q.kinds ? new Set(q.kinds) : undefined
  const allocs = q.alloc ? new Set(q.alloc) : undefined
  const excluded = q.excludeSections ? new Set(q.excludeSections) : undefined
  if (q.region) {
    const u = regions.find((r) => r.region.name === q.region)
    if (!u) return NaN
    const role = q.role ?? 'both'
    let n = 0
    for (const p of u.placements) {
      if (role !== 'both' && p.role !== role) continue
      if (kinds && !kinds.has(p.kind)) continue
      if (excluded?.has(map.sections[p.section].name)) continue
      n += p.size
    }
    return n
  }
  let n = 0
  map.sections.forEach((s, i) => {
    if (q.space && s.space !== q.space) return
    if (excluded?.has(s.name)) return
    /* role "both": sections copied from a load image (code run from RAM) occupy both places */
    const copied = q.role === 'both' && q.measure !== 'image' && s.loadAddress !== undefined && s.loadAddress !== s.address
    for (const r of runsCache[i]) {
      if (kinds && !kinds.has(r.kind)) continue
      if (allocs && !allocs.has(r.alloc)) continue
      n += q.measure === 'image' ? r.image : r.size
      if (copied && r.alloc === 'load') n += r.image
    }
  })
  return n
}

function baseNameOf(path: string): string {
  const i = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  return i >= 0 ? path.slice(i + 1) : path
}
