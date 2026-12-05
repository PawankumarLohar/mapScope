/**
 * finalize(): turn a parser's ParsedMap into a complete, normalized LinkMap.
 *
 *  1. address spaces (default single byte-addressed space)
 *  2. section kind / alloc (classify by attributes + name when the parser left them open)
 *  3. regions (declared ones get a kind; maps without regions get synthesized ones)
 *  4. section → region assignment by address (run and load)
 *  5. symbol → section/contribution linking by address, alias merging, size derivation
 *  6. address width for formatting
 *
 * Parsers must emit contributions in address order is NOT required: finalize sorts
 * them and remaps symbol.contribution indexes.
 */
import { allocForKind, classifyRegion, classifySection } from './classify.ts'
import {
  DEFAULT_SPACE,
  type AddressSpace,
  type Contribution,
  type LinkMap,
  type MapSymbol,
  type MemoryRegion,
  type ParsedMap,
  type RegionKind,
  type Section,
  type SectionKind,
  type SourceInfo,
} from './model.ts'
import { addressDigitsFor, WarningSink } from './util.ts'

const RAM_KINDS: ReadonlySet<SectionKind> = new Set(['data', 'bss', 'noinit', 'heap', 'stack'])
const ROM_KINDS: ReadonlySet<SectionKind> = new Set(['vectors', 'code', 'rodata', 'config', 'eeprom'])

function finiteOr(n: number | undefined, fallback: number): number {
  return typeof n === 'number' && Number.isFinite(n) ? n : fallback
}

/** Smallest declared region of `space` that contains `addr`. */
export function findRegion(regions: MemoryRegion[], space: string, addr: number): MemoryRegion | undefined {
  let best: MemoryRegion | undefined
  for (const r of regions) {
    if (r.space !== space || r.length <= 0) continue
    if (addr >= r.origin && addr < r.origin + r.length && (!best || r.length < best.length)) best = r
  }
  return best
}

export function finalize(parsed: ParsedMap, source: SourceInfo): LinkMap {
  const warn = new WarningSink()
  for (const w of parsed.warnings ?? []) warn.add(w)

  /* ── 1. address spaces ── */
  const spaces: AddressSpace[] = parsed.spaces?.length ? parsed.spaces.map((s) => ({ ...s })) : [{ ...DEFAULT_SPACE }]
  const spaceIds = new Set(spaces.map((s) => s.id))
  const defaultSpace = spaces[0].id
  const ensureSpace = (id: string | undefined): string => {
    const s = id || defaultSpace
    if (!spaceIds.has(s)) {
      spaces.push({ id: s, name: s, unit: 'byte', bytesPerUnit: 1 })
      spaceIds.add(s)
      warn.add(`Address space "${s}" was not declared; assuming byte addressing`)
    }
    return s
  }

  /* ── 2. sections ── */
  const symbolRemaps: Array<Map<number, number> | undefined> = []
  const sections: Section[] = parsed.sections.map((ps, idx) => {
    const kind: SectionKind = ps.kind ?? classifySection(ps.name, ps.attributes)
    const alloc = ps.alloc ?? allocForKind(kind)
    let address = finiteOr(ps.address, 0)
    let size = finiteOr(ps.size, 0)
    if (size < 0) {
      warn.add(`Section ${ps.name} has a negative size; treated as 0`)
      size = 0
    }
    if (address < 0) address = 0

    /* contributions: validate + stable sort by address, remembering the permutation */
    const raw = (ps.contributions ?? []).map((c, i) => ({ c, i }))
    const valid = raw.filter(({ c }) => Number.isFinite(c.address) && Number.isFinite(c.size) && c.size >= 0)
    if (valid.length !== raw.length) warn.add(`Some input sections of ${ps.name} had invalid numbers and were skipped`)
    let sorted = true
    for (let k = 1; k < valid.length; k++) if (valid[k].c.address < valid[k - 1].c.address) { sorted = false; break }
    if (!sorted) valid.sort((a, b) => a.c.address - b.c.address || a.i - b.i)
    if (!sorted || valid.length !== raw.length) {
      const m = new Map<number, number>()
      valid.forEach((v, newIndex) => m.set(v.i, newIndex))
      symbolRemaps[idx] = m
    }
    const contributions: Contribution[] = valid.map(({ c }) => ({ ...c }))

    const section: Section = {
      ...ps,
      space: ensureSpace(ps.space),
      address,
      size,
      kind,
      alloc,
      contributions,
    }
    if (section.loadSpace) section.loadSpace = ensureSpace(section.loadSpace)
    if (section.loadAddress !== undefined && !Number.isFinite(section.loadAddress)) delete section.loadAddress
    return section
  })

  /* ── 3. regions ── */
  let regions: MemoryRegion[] = parsed.regions
    .filter((r) => r.name !== '*default*')
    .map((r) => ({
      ...r,
      space: ensureSpace(r.space),
      origin: finiteOr(r.origin, 0),
      length: Math.max(0, finiteOr(r.length, 0)),
      kind: r.kind ?? classifyRegion(r.name, r.attributes),
    }))

  if (!regions.length) regions = synthesizeRegions(sections, spaces)

  /* ── 4. section → region ── */
  const regionNames = new Set(regions.map((r) => r.name))
  for (const s of sections) {
    if (s.alloc === 'noalloc') continue
    if (s.region && !regionNames.has(s.region)) {
      warn.add(`Section ${s.name} names unknown region "${s.region}"`)
      s.region = undefined
    }
    if (!s.region) s.region = findRegion(regions, s.space, s.address)?.name
    const hasImage = s.loadAddress !== undefined && (s.loadAddress !== s.address || (s.loadSpace && s.loadSpace !== s.space))
    if (hasImage && s.loadRegion && !regionNames.has(s.loadRegion)) s.loadRegion = undefined
    if (hasImage && !s.loadRegion) s.loadRegion = findRegion(regions, s.loadSpace ?? s.space, s.loadAddress!)?.name
  }

  /* region kinds from contents when name/attributes were inconclusive */
  for (const r of regions) {
    if (r.kind) continue
    const inside = sections.filter((s) => s.region === r.name && s.alloc !== 'noalloc' && s.size > 0)
    const kinds = new Set<SectionKind>()
    for (const s of inside) {
      kinds.add(s.kind)
      for (const c of s.contributions) if (c.kind) kinds.add(c.kind)
    }
    const hasLoad = sections.some((s) => s.loadRegion === r.name)
    let k: RegionKind = 'other'
    if ([...kinds].some((x) => RAM_KINDS.has(x))) k = 'ram'
    else if ([...kinds].some((x) => ROM_KINDS.has(x)) || hasLoad) k = 'flash'
    r.kind = k
  }

  /* ── 5. symbols ── */
  const symbols = linkSymbols(parsed.symbols, sections, symbolRemaps, ensureSpace, warn)

  /* ── 6. formatting width ── */
  let maxAddr = 0
  for (const r of regions) maxAddr = Math.max(maxAddr, r.origin + Math.max(0, r.length - 1))
  for (const s of sections) {
    if (s.alloc === 'noalloc') continue
    maxAddr = Math.max(maxAddr, s.address + Math.max(0, s.size - 1), s.loadAddress ?? 0)
  }
  const bits = parsed.target?.addressBits
  const addressDigits = bits ? Math.max(4, Math.ceil(bits / 4)) : addressDigitsFor(maxAddr)

  return {
    format: parsed.format,
    target: { ...(parsed.target ?? {}) },
    spaces,
    regions,
    sections,
    symbols,
    reportedTotals: parsed.reportedTotals ?? [],
    warnings: warn.list(),
    discarded: parsed.discarded ?? [],
    inclusions: parsed.inclusions ?? [],
    source,
    addressDigits,
  }
}

/* ───────────────────────── region synthesis ───────────────────────── */

/**
 * Maps without a memory-region table (lld, Renesas, SDCC, …): cluster the
 * allocated run and load ranges of each address space on large address gaps.
 * Synthetic regions have length = the placed span and `synthetic: true`;
 * analyze() treats their capacity as unknown unless the user overrides it.
 */
function synthesizeRegions(sections: Section[], spaces: AddressSpace[]): MemoryRegion[] {
  const out: MemoryRegion[] = []
  const used = new Set<string>()
  for (const sp of spaces) {
    const ranges: Array<{ a: number; b: number; ram: boolean }> = []
    for (const s of sections) {
      if (s.alloc === 'noalloc' || s.size <= 0) continue
      if (s.space === sp.id) {
        const ram = RAM_KINDS.has(s.kind) || s.contributions.some((c) => c.kind !== undefined && RAM_KINDS.has(c.kind))
        ranges.push({ a: s.address, b: s.address + s.size, ram })
      }
      if (s.loadAddress !== undefined && (s.loadSpace ?? s.space) === sp.id && s.loadAddress !== s.address && s.alloc === 'load') {
        ranges.push({ a: s.loadAddress, b: s.loadAddress + (s.loadSize ?? s.size), ram: false })
      }
    }
    if (!ranges.length) continue
    ranges.sort((x, y) => x.a - y.a)
    const span = ranges[ranges.length - 1].b - ranges[0].a
    const gapLimit = Math.max(span <= 0x10000 ? 0x100 : 0x1000, span / 16)
    const clusters: Array<{ a: number; b: number; ram: boolean }> = []
    let cur = { ...ranges[0] }
    for (const r of ranges.slice(1)) {
      if (r.a - cur.b > gapLimit) {
        clusters.push(cur)
        cur = { ...r }
      } else {
        cur.b = Math.max(cur.b, r.b)
        cur.ram = cur.ram || r.ram
      }
    }
    clusters.push(cur)
    for (const c of clusters) {
      const base = c.ram ? 'RAM' : 'ROM'
      let name = spaces.length > 1 ? `${sp.name} ${base}` : base
      if (used.has(name)) name = `${name} @ 0x${c.a.toString(16).toUpperCase()}`
      used.add(name)
      out.push({
        name,
        space: sp.id,
        origin: c.a,
        length: Math.max(1, c.b - c.a),
        kind: c.ram ? 'ram' : 'flash',
        synthetic: true,
        note: 'Derived from section placement — the map declares no memory regions.',
      })
    }
  }
  return out
}

/* ───────────────────────── symbol linking ───────────────────────── */

interface Interval {
  start: number
  end: number
  index: number
}

function buildIndex(sections: Section[]): Map<string, Interval[]> {
  const bySpace = new Map<string, Interval[]>()
  sections.forEach((s, index) => {
    if (s.alloc === 'noalloc') return
    const list = bySpace.get(s.space) ?? []
    list.push({ start: s.address, end: s.address + Math.max(s.size, 0), index })
    bySpace.set(s.space, list)
  })
  for (const list of bySpace.values()) list.sort((a, b) => a.start - b.start || a.end - b.end)
  return bySpace
}

/** Most specific (smallest) interval containing addr; zero-size intervals match only their exact address. */
function lookup(list: Interval[] | undefined, addr: number): number | undefined {
  if (!list?.length) return undefined
  /* binary search: last interval with start <= addr */
  let lo = 0
  let hi = list.length - 1
  let last = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (list[mid].start <= addr) {
      last = mid
      lo = mid + 1
    } else hi = mid - 1
  }
  let best: Interval | undefined
  /* scan back over candidates that may still contain addr (overlaps are rare, so this stays short) */
  for (let k = last, steps = 0; k >= 0 && steps < 64; k--, steps++) {
    const iv = list[k]
    const contains = iv.end > iv.start ? addr >= iv.start && addr < iv.end : addr === iv.start
    if (contains && (!best || iv.end - iv.start < best.end - best.start)) best = iv
  }
  return best?.index
}

function contributionAt(section: Section, addr: number): number | undefined {
  const cs = section.contributions
  let lo = 0
  let hi = cs.length - 1
  let found: number | undefined
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (cs[mid].address <= addr) {
      found = mid
      lo = mid + 1
    } else hi = mid - 1
  }
  /* prefer a non-empty contribution that actually contains addr; walk back over zero-size ones */
  for (let k = found ?? -1; k >= 0 && k >= (found ?? 0) - 8; k--) {
    const c = cs[k]
    if (c.fill) continue
    if (addr >= c.address && addr < c.address + c.size) return k
  }
  return undefined
}

function linkSymbols(
  input: MapSymbol[],
  sections: Section[],
  remaps: Array<Map<number, number> | undefined>,
  ensureSpace: (id: string | undefined) => string,
  warn: WarningSink,
): MapSymbol[] {
  const index = buildIndex(sections)
  const symbols: MapSymbol[] = []

  for (const raw of input) {
    if (!raw.name || !Number.isFinite(raw.address)) continue
    const s: MapSymbol = { ...raw }
    if (s.size !== undefined && (!Number.isFinite(s.size) || s.size < 0)) delete s.size
    if (s.size !== undefined && !s.sizeSource) s.sizeSource = 'map'

    /* remap contribution indexes of sections whose contributions were re-sorted */
    if (s.section !== undefined) {
      if (s.section < 0 || s.section >= sections.length) {
        warn.add('Some symbols referenced a section index that does not exist')
        delete s.section
        delete s.contribution
      } else if (s.contribution !== undefined) {
        const m = remaps[s.section]
        if (m) {
          const n = m.get(s.contribution)
          if (n === undefined) delete s.contribution
          else s.contribution = n
        }
        if (s.contribution !== undefined && s.contribution >= sections[s.section].contributions.length) delete s.contribution
      }
    }

    s.space = ensureSpace(s.space ?? (s.section !== undefined ? sections[s.section].space : undefined))

    if (s.section === undefined && s.type !== 'abs') {
      const hit = lookup(index.get(s.space), s.address)
      if (hit !== undefined) s.section = hit
    }
    if (s.section !== undefined && s.contribution === undefined) {
      const c = contributionAt(sections[s.section], s.address)
      if (c !== undefined) s.contribution = c
    }
    if (s.section !== undefined && s.contribution !== undefined) {
      const c = sections[s.section].contributions[s.contribution]
      if (!s.object && c.object) s.object = c.object
      if (!s.library && c.library) s.library = c.library
    }
    if (!s.type && s.section !== undefined) {
      const sec = sections[s.section]
      const k = (s.contribution !== undefined ? sec.contributions[s.contribution].kind : undefined) ?? sec.kind
      s.type = k === 'code' || k === 'vectors' ? (k === 'vectors' ? 'object' : 'func') : 'object'
    }
    symbols.push(s)
  }

  deriveSizes(symbols, sections)
  return mergeAliases(symbols)
}

/**
 * For symbols without a stated size, derive it from the distance to the next
 * symbol inside the same contribution (or section when there are no
 * contributions), clipped to the container's end. Linker-generated symbols are
 * position markers: they neither get a derived size nor cut other symbols short.
 */
function deriveSizes(symbols: MapSymbol[], sections: Section[]): void {
  const groups = new Map<string, MapSymbol[]>()
  for (const s of symbols) {
    if (s.section === undefined || s.linkerGenerated) continue
    const key = s.section + ':' + (s.contribution ?? -1)
    const g = groups.get(key)
    if (g) g.push(s)
    else groups.set(key, [s])
  }
  for (const [key, group] of groups) {
    if (!group.some((s) => s.size === undefined)) continue
    const [secStr, conStr] = key.split(':')
    const sec = sections[Number(secStr)]
    const ci = Number(conStr)
    const end = ci >= 0 ? sec.contributions[ci].address + sec.contributions[ci].size : sec.address + sec.size
    group.sort((a, b) => a.address - b.address)
    for (let k = 0; k < group.length; k++) {
      const s = group[k]
      if (s.size !== undefined) continue
      let next = end
      for (let j = k + 1; j < group.length; j++) {
        if (group[j].address > s.address) {
          next = Math.min(group[j].address, end)
          break
        }
      }
      s.size = Math.max(0, next - s.address)
      s.sizeSource = 'derived'
    }
  }
}

/** Symbols with derived sizes at the same address in the same container are aliases of one object. */
function mergeAliases(symbols: MapSymbol[]): MapSymbol[] {
  const out: MapSymbol[] = []
  const seen = new Map<string, MapSymbol>()
  for (const s of symbols) {
    if (s.sizeSource !== 'derived' || s.section === undefined) {
      out.push(s)
      continue
    }
    const key = `${s.space}:${s.section}:${s.contribution ?? -1}:${s.address}`
    const first = seen.get(key)
    if (first) {
      ;(first.aliases ??= []).push(s.name)
      continue
    }
    seen.set(key, s)
    out.push(s)
  }
  return out
}
