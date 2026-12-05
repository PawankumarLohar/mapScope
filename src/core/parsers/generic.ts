/**
 * Generic (heuristic) reader for map files no dedicated parser understands.
 *
 * It looks for table rows that pair a section-like name with an address and
 * a size, in either order:
 *
 *   .text        0x08000000   0x00001234   …        (name, address, size)
 *   0x08000000   0x00001234   .text        …        (address, size, name)
 *   .text   code   0x000100   program   0x000020    (name, kind, address, space, size — MPLINK style)
 *   start 00008080 end 000081b5 length 309 segment .text   (Cosmic clnk style)
 *
 * Rows whose name does not look like a section become sized symbols. The
 * result is approximate; the format name says so and a warning explains it.
 */
import { classifySection } from '../classify.ts'
import type { FormatId, MapParser, MapSymbol, ParsedMap, ParsedSection, ParserContext } from '../model.ts'
import { MapParseError } from '../model.ts'
import { splitLines, WarningSink } from '../util.ts'

const SECTION_LIKE = /^(\.[\w.$@-]+|[A-Z][A-Z0-9_]*(CODE|CONST|DATA|BSS|TEXT|RAM|ROM|STACK|HEAP|VECT\w*|INIT\w*|SEG|_SEC)\w*|(text|data|bss|rodata|const|code|stack|heap|vectors?|init|noinit|sdata|sbss)\w*)$/i
const HEXNUM = '(?:0x|\\$)?([0-9A-Fa-f]{1,16})h?'

interface Template {
  re: RegExp
  /** indexes of name, address, size groups */
  name: number
  addr: number
  size: number
  hexSize: boolean
}

const TEMPLATES: Template[] = [
  { re: new RegExp(`^\\s*([.A-Za-z_$][\\w.$@:-]*)\\s+0x([0-9A-Fa-f]{1,16})\\s+0x([0-9A-Fa-f]{1,16})\\b`), name: 1, addr: 2, size: 3, hexSize: true },
  { re: new RegExp(`^\\s*0x([0-9A-Fa-f]{1,16})\\s+0x([0-9A-Fa-f]{1,16})\\s+([.A-Za-z_$][\\w.$@:-]*)`), name: 3, addr: 1, size: 2, hexSize: true },
  { re: new RegExp(`^\\s*([.A-Za-z_$][\\w.$@:-]*)\\s+\\w+\\s+0x([0-9A-Fa-f]{1,16})\\s+\\w+\\s+0x([0-9A-Fa-f]{1,16})\\b`), name: 1, addr: 2, size: 3, hexSize: true },
  { re: /^\s*start\s+([0-9A-Fa-f]+)\s+end\s+[0-9A-Fa-f]+\s+length\s+(\d+)\s+segment\s+(\S+)/, name: 3, addr: 1, size: 2, hexSize: false },
  { re: new RegExp(`^\\s*([.A-Za-z_$][\\w.$@:-]*)\\s+${HEXNUM}\\s+${HEXNUM}\\s*$`), name: 1, addr: 2, size: 3, hexSize: true },
]

/** Formats recognized by signature but read with the generic reader. */
export const NAMED_FALLBACKS: Array<{ id: FormatId; name: string; vendor: string; re: RegExp; confidence: number }> = [
  { id: 'renesas', name: 'Renesas Optimizing Linker', vendor: 'Renesas', re: /Renesas Optimizing Linker|\*\*\* Mapping List \*\*\*|^Optimizing Linkage Editor/m, confidence: 0.95 },
  { id: 'tasking', name: 'TASKING linker', vendor: 'TASKING', re: /TASKING .*(linker|locator)|^\*+ Section Information \*+|\* Locate Result\b/im, confidence: 0.95 },
  { id: 'cosmic', name: 'COSMIC clnk', vendor: 'COSMIC Software', re: /^\s*start\s+[0-9a-f]+\s+end\s+[0-9a-f]+\s+length\s+\d+\s+segment\s+\S+/m, confidence: 0.9 },
  { id: 'ghs', name: 'Green Hills linker', vendor: 'Green Hills Software', re: /Green Hills|^\s*Image Summary\s*$|^\s*Load Map\b.*\n.*Section\s+Base\s+Size/m, confidence: 0.92 },
]

export function parseGeneric(text: string, ctx: ParserContext, as?: { id: FormatId; name: string; vendor?: string }): ParsedMap {
  const lines = splitLines(text)
  const warn = new WarningSink()
  const scores = TEMPLATES.map(() => 0)
  const sample = lines.slice(0, Math.min(lines.length, 20000))
  for (const l of sample) TEMPLATES.forEach((t, i) => {
    const m = l.match(t.re)
    if (m && SECTION_LIKE.test(m[t.name])) scores[i]++
  })
  const order = scores.map((s, i) => [s, i] as const).sort((a, b) => b[0] - a[0]).filter(([s]) => s > 0).map(([, i]) => TEMPLATES[i])
  if (!order.length) throw new MapParseError('No table of section names, addresses and sizes was found.')

  const sections: ParsedSection[] = []
  const symbols: MapSymbol[] = []
  const seen = new Set<string>()
  const n = lines.length
  const every = Math.max(1, Math.floor(n / 50))
  for (let i = 0; i < n; i++) {
    if (ctx.progress && i % every === 0) ctx.progress(i / n)
    const l = lines[i]
    for (const t of order) {
      const m = l.match(t.re)
      if (!m) continue
      const name = m[t.name]
      const address = parseInt(m[t.addr], 16)
      const size = t.hexSize ? parseInt(m[t.size], 16) : Number(m[t.size])
      if (!Number.isFinite(address) || !Number.isFinite(size) || size < 0 || size > 0x40000000) break
      const key = `${name}@${address}`
      if (seen.has(key)) break
      seen.add(key)
      if (SECTION_LIKE.test(name)) {
        if (size === 0) break
        const kind = classifySection(name)
        sections.push({
          name,
          space: 'mem',
          address,
          size,
          kind,
          alloc: kind === 'debug' ? 'noalloc' : ['bss', 'noinit', 'heap', 'stack'].includes(kind) ? 'nobits' : 'load',
          contributions: [],
        })
      } else if (size > 0) symbols.push({ name, address, size, sizeSource: 'map', binding: 'global' })
      break
    }
  }
  if (!sections.length) throw new MapParseError('No sections could be recognized.')

  /* sections listed twice (summary + detail) or nested inside another one: keep the outermost */
  sections.sort((a, b) => a.address - b.address || b.size - a.size)
  const kept: ParsedSection[] = []
  for (const s of sections) {
    const parent = kept.find((p) => p.alloc !== 'noalloc' && s.alloc !== 'noalloc' && p.address <= s.address && p.address + p.size >= s.address + s.size && p !== s)
    if (parent) {
      parent.contributions.push({ name: s.name, address: s.address, size: s.size })
      continue
    }
    kept.push(s)
  }
  warn.add('Read with the generic reader: sections and sizes were recognized heuristically and may be incomplete.')
  return {
    format: { id: as?.id ?? 'generic', name: as ? `${as.name} (generic reader)` : 'Unknown format (generic reader)', vendor: as?.vendor, confidence: 0 },
    regions: [],
    sections: kept,
    symbols,
    warnings: warn.list(),
  }
}

export const genericParser: MapParser = {
  id: 'generic',
  name: 'Generic (heuristic)',
  detect(): number {
    return 0
  },
  parse(text: string, ctx: ParserContext): ParsedMap {
    return parseGeneric(text, ctx)
  },
}

/** A parser for a recognized format that is read with the generic reader. */
export function namedFallback(id: FormatId): MapParser {
  const f = NAMED_FALLBACKS.find((x) => x.id === id)!
  return {
    id,
    name: f.name,
    detect: (sample: string) => (f.re.test(sample) ? f.confidence : 0),
    parse: (text: string, ctx: ParserContext) => parseGeneric(text, ctx, f),
  }
}
