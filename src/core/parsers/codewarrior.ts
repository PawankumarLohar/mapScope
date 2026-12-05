/**
 * Freescale / NXP CodeWarrior SmartLinker maps (HC(S)08, HC(S)12, ColdFire V1
 * "PROGRAM "x.abs"" style).
 *
 *   SECTION-ALLOCATION SECTION
 *   Section Name                    Size  Type     From       To       Segment
 *   .text                           4166     R     0xC153     0xD198   ROM_C000
 *   .bss                            1968   R/W      0x801      0xFB0   RAM
 *   .abs_section_3f                    1   N/I       0x3F       0x3F   .absSeg0     ← I/O register
 *   Summary of section sizes per section type:
 *   READ_ONLY (R):        1457 (dec:     5207)
 *   OBJECT-ALLOCATION SECTION
 *   MODULE:                 -- tasks.c.o --
 *   - PROCEDURES:
 *        xTaskCreate                               C3F2     1A2     418       2   .text
 *
 * Sections come from the allocation table (absolute N/I sections are I/O
 * registers and are left out); placement segments become regions without a
 * stated capacity (the .prm file defines them). Procedures and variables of
 * every module become symbols and per-module contributions.
 */
import { classifySectionName } from '../classify.ts'
import type { Contribution, MapParser, MapSymbol, MemoryRegion, ParsedMap, ParsedSection, ParserContext, ReportedTotal, SectionKind, TargetInfo } from '../model.ts'
import { MapParseError } from '../model.ts'
import { splitLines, WarningSink } from '../util.ts'

export function detectCodewarrior(sample: string): number {
  if (/^SECTION-ALLOCATION SECTION\s*$/m.test(sample) && /SmartLinker|^TARGET SECTION\s*$/m.test(sample)) return 0.98
  if (/^Linker\s*:\s*SmartLinker/m.test(sample)) return 0.97
  if (/^OBJECT-ALLOCATION SECTION\s*$/m.test(sample)) return 0.9
  if (/^#>\w+\s+#>\w+/m.test(sample) && /Link map of /.test(sample)) return 0.5 // MWLD (CodeWarrior for ColdFire/PPC)
  return 0
}

const RE_ALLOC = /^(\S+)\s+(\d+)\s+(R\/W|R|N\/I)\s+0x([0-9A-Fa-f]+)\s+0x([0-9A-Fa-f]+)\s+(\S+)\s*$/
const RE_OBJ = /^\s+(\S+)\s+([0-9A-Fa-f]+)\s+([0-9A-Fa-f]+)\s+(\d+)\s+(\d+)\s+(\S+)/

function kindFor(name: string, type: string, addr: number): SectionKind {
  const byName = classifySectionName(name)
  if (type === 'R') {
    if (/^\.abs_section_/.test(name) && addr >= 0xff00) return 'vectors'
    if (/^\.(init|text)|_CODE$|^NON_BANKED$|^RUNTIME$|^COPY_?CODE|^CODE/i.test(name)) return 'code'
    if (/^\.(startData|copy|rodata\d*|const)|_CONST$|^STRINGS?$/i.test(name)) return 'rodata'
    if (byName !== 'other' && byName !== 'bss' && byName !== 'data') return byName
    return 'code'
  }
  if (type === 'N/I') return 'noinit'
  if (byName === 'stack' || byName === 'heap' || byName === 'data' || byName === 'noinit') return byName
  if (/^\.data|_DATA$/i.test(name)) return 'data'
  return 'bss'
}

export const codewarriorParser: MapParser = {
  id: 'codewarrior',
  name: 'CodeWarrior SmartLinker',
  detect: detectCodewarrior,
  parse(text: string, ctx: ParserContext): ParsedMap {
    const lines = splitLines(text)
    const warn = new WarningSink()
    const rows: Array<{ name: string; size: number; type: string; from: number; to: number; seg: string }> = []
    const objects: Array<{ name: string; addr: number; size: number; section: string; module: string; proc: boolean }> = []
    const totals: ReportedTotal[] = []
    let block: 'none' | 'alloc' | 'objects' = 'none'
    let module = ''
    let proc = true
    const n = lines.length
    const every = Math.max(1, Math.floor(n / 50))

    for (let i = 0; i < n; i++) {
      if (ctx.progress && i % every === 0) ctx.progress(i / n)
      const l = lines[i]
      if (/^\*{20,}/.test(l)) {
        block = 'none'
        continue
      }
      if (/^SECTION-ALLOCATION SECTION/.test(l)) {
        block = 'alloc'
        continue
      }
      if (/^OBJECT-ALLOCATION SECTION/.test(l)) {
        block = 'objects'
        continue
      }
      const sum = l.match(/^(READ_ONLY|READ_WRITE|NO_INIT) \((R|R\/W|N\/I)\):\s+[0-9A-Fa-f]+ \(dec:\s+(\d+)\)/)
      if (sum) {
        const value = Number(sum[3])
        if (sum[1] === 'READ_ONLY') totals.push({ key: 'cw.ro', label: 'Read-only sections (R)', value, unit: 'bytes', raw: l.trim(), query: { kinds: ['vectors', 'code', 'rodata', 'config', 'other'] } })
        if (sum[1] === 'READ_WRITE') totals.push({ key: 'cw.rw', label: 'Read-write sections (R/W)', value, unit: 'bytes', raw: l.trim(), query: { kinds: ['data', 'bss', 'stack', 'heap'] } })
        continue
      }
      if (block === 'alloc') {
        const m = l.match(RE_ALLOC)
        if (m) rows.push({ name: m[1], size: Number(m[2]), type: m[3], from: parseInt(m[4], 16), to: parseInt(m[5], 16), seg: m[6] })
        continue
      }
      if (block === 'objects') {
        const mod = l.match(/^MODULE:\s+--\s+(.+?)\s+--\s*$/)
        if (mod) {
          module = mod[1]
          continue
        }
        if (/^- PROCEDURES:/.test(l)) {
          proc = true
          continue
        }
        if (/^- VARIABLES:/.test(l)) {
          proc = false
          continue
        }
        const o = l.match(RE_OBJ)
        if (o && module) objects.push({ name: o[1], addr: parseInt(o[2], 16), size: Number(o[4]), section: o[6], module, proc })
      }
    }

    if (!rows.length) throw new MapParseError('No SECTION-ALLOCATION table found in the CodeWarrior map.')

    /* ── sections (I/O register sections excluded) ── */
    const sections: ParsedSection[] = []
    const byName = new Map<string, number>()
    let registers = 0
    for (const r of rows) {
      if (r.type === 'N/I' && /^\.abs_section_/.test(r.name)) {
        registers += r.size
        continue
      }
      const kind = kindFor(r.name, r.type, r.from)
      byName.set(r.name, sections.length)
      sections.push({
        name: r.name,
        space: 'mem',
        address: r.from,
        size: r.size,
        kind,
        alloc: ['bss', 'noinit', 'heap', 'stack'].includes(kind) ? 'nobits' : 'load',
        attributes: r.type,
        group: r.seg,
        region: /^\.absSeg/.test(r.seg) ? undefined : r.seg,
        contributions: [],
      })
    }
    if (registers) warn.add(`${registers} bytes of absolute I/O register definitions are not counted as memory.`)

    /* ── symbols & per-module contributions ── */
    const symbols: MapSymbol[] = []
    const lib = (m: string) => m.match(/^(.*?)\s+\((.+)\)$/)
    for (const o of objects) {
      const si = byName.get(o.section)
      if (si === undefined) continue // registers
      const lm = lib(o.module)
      const object = lm ? lm[1] : o.module
      const library = lm ? lm[2] : undefined
      symbols.push({ name: o.name, address: o.addr, size: o.size, sizeSource: 'map', type: o.proc ? 'func' : 'object', binding: 'global', object, library })
      const c: Contribution = { name: o.section, address: o.addr, size: o.size, object, ...(library ? { library } : {}) }
      sections[si].contributions.push(c)
    }

    /* ── regions: placement segments (capacity is defined in the .prm, not in the map) ── */
    const segs = new Map<string, { lo: number; hi: number; rw: boolean }>()
    for (const r of rows) {
      if (/^\.absSeg/.test(r.seg) || r.size <= 0) continue
      const e = segs.get(r.seg) ?? { lo: Infinity, hi: -Infinity, rw: false }
      e.lo = Math.min(e.lo, r.from)
      e.hi = Math.max(e.hi, r.to)
      e.rw ||= r.type === 'R/W'
      segs.set(r.seg, e)
    }
    const regions: MemoryRegion[] = [...segs.entries()].map(([name, e]) => ({
      name,
      space: 'mem',
      origin: e.lo,
      length: e.hi - e.lo + 1,
      kind: e.rw ? 'ram' : 'flash',
      synthetic: true,
      note: 'Placement segment; its size is defined in the .prm file',
    }))
    /* the absolute read-only block at the top of memory is the vector table */
    for (const r of rows) {
      if (!/^\.absSeg/.test(r.seg) || r.type !== 'R' || r.size < 8) continue
      regions.push({ name: r.from >= 0xff00 ? 'VECTORS' : r.seg, space: 'mem', origin: r.from, length: r.to - r.from + 1, kind: 'flash', synthetic: true })
    }
    for (const s of sections) if (s.region && !segs.has(s.region)) delete s.region

    const cpu = text.match(/^Processor\s*:\s*(.+?)\s*$/m)?.[1]
    const target: TargetInfo = { arch: cpu && /HC12|HCS12|S12/i.test(cpu) ? 'hc12' : cpu && /HC08|HCS08|S08/i.test(cpu) ? 'hc08' : cpu && /ColdFire/i.test(cpu) ? 'coldfire' : undefined, archName: cpu?.replace(/^Motorola /, 'Freescale '), endian: 'big' }
    const model = text.match(/^Memory Model\s*:\s*(\S+)/m)?.[1]
    if (model) target.evidence = [`Memory model ${model}`]
    const out = text.match(/^PROGRAM "(.+?)"/m)?.[1]
    if (out) target.output = out
    const version = text.match(/SmartLinker V-(\d+\.\d+\.\d+)/)?.[1]
    return {
      format: { id: 'codewarrior', name: 'CodeWarrior SmartLinker', vendor: 'NXP / Freescale', version, confidence: 0 },
      target,
      regions,
      sections,
      symbols,
      reportedTotals: totals,
      warnings: warn.list(),
    }
  },
}
