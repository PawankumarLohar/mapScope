/**
 * IAR ILINK map parser (IAR Embedded Workbench for Arm, RX, RH850, RISC-V,
 * RL78, MSP430 …: "IAR ELF Linker V9.10.1.308/W64 for ARM").
 *
 *   *** PLACEMENT SUMMARY
 *   "P1":  place in [from 0x800'0000 to 0x81f'ffff] { ro };
 *     Section            Kind         Address    Size  Object
 *   "P1":                                      0x5c1c
 *     .text              ro code   0x800'0298  0x1418  stm32h7xx_hal_dma.o [4]
 *     Initializer bytes  const     0x800'5eb0    0x20  <for P2-1>
 *                                - 0x800'5ed0  0x5c38
 *   "P2", part 1 of 3:                           0x10
 *     P2-1                        0x2000'0000    0xe  <Init block>
 *       .data            inited   0x2000'0000     0x4  stm32h7xx_hal.o [4]
 *   *** ENTRY LIST
 *   BusFault_Handler         0x800'43d3    0x2  Code  Gb  stm32h7xx_it.o [2]
 *     17'870 bytes of readonly  code memory
 *
 * Numbers use ' as digit separator. Each placement group (part) becomes one
 * heterogeneous section; containers (<Block>, <Init block>) are skipped in
 * favour of their contents. Ranges in the placement directives become memory
 * regions. Initializer bytes are counted as read-only data (that is where
 * IAR counts them), so the RAM copies carry no separate load image.
 */
import { classifySectionName } from '../classify.ts'
import type { Contribution, MapParser, MapSymbol, MemoryRegion, ParsedMap, ParsedSection, ParserContext, ReportedTotal, SectionKind, TargetInfo } from '../model.ts'
import { MapParseError } from '../model.ts'
import { parseHex, splitLines, WarningSink } from '../util.ts'

export function detectIar(sample: string): number {
  if (/IAR ELF Linker V\d/.test(sample)) return 0.99
  if (/^\*\*\* PLACEMENT SUMMARY\s*$/m.test(sample) && /^\*\*\* (ENTRY LIST|MODULE SUMMARY|INIT TABLE)/m.test(sample)) return 0.95
  if (/bytes of readonly\s+code memory/.test(sample) && /bytes of readwrite data memory/.test(sample)) return 0.9
  return 0
}

const N = `0x[0-9a-fA-F']+`
const KINDS = 'ro code|rw code|const|inited|zero|uninit|ro data|rw data|code|data'
const RE_GROUP = new RegExp(`^(\\S.*?)(?:, part (\\d+) of (\\d+))?:\\s+(${N})\\s*$`)
const RE_END = new RegExp(`^\\s+- (${N})\\s+(${N})\\s*$`)
const RE_ROW = new RegExp(`^(\\s+)(\\S.*?)\\s+(?:(${KINDS})\\s+)?(${N})\\s+(?:(\\d+)\\s+)?(${N})\\s+(.*?)\\s*$`)
const RE_CONT = new RegExp(`^\\s+(?:(${KINDS})\\s+)?(${N})\\s+(?:(\\d+)\\s+)?(${N})\\s+(.*?)\\s*$`)
const RE_RANGE = new RegExp(`\\[from (${N}) to (${N})\\]`, 'g')
const RE_ENTRY = new RegExp(`^(\\S.*?)\\s+(${N})\\s+(?:(${N}|--)\\s+)?(?:(Code|Data)\\s+)?(Gb|Lc|Wk)\\s+(.*?)\\s*$`)
const RE_ENTRY_CONT = new RegExp(`^\\s+(${N})\\s+(?:(${N}|--)\\s+)?(?:(Code|Data)\\s+)?(Gb|Lc|Wk)\\s+(.*?)\\s*$`)

function kindOf(iarKind: string | undefined, name: string): { kind: SectionKind; alloc: 'load' | 'nobits' } {
  const byName = classifySectionName(name)
  const k = iarKind ?? ''
  if (k === 'uninit' || k === 'zero') {
    if (byName === 'stack' || byName === 'heap') return { kind: byName, alloc: 'nobits' }
    if (/^CSTACK|^RSTACK|^SVC_STACK|^IRQ_STACK|^ISTACK|STACK/i.test(name)) return { kind: 'stack', alloc: 'nobits' }
    if (/HEAP/i.test(name)) return { kind: 'heap', alloc: 'nobits' }
    return { kind: k === 'zero' ? 'bss' : 'noinit', alloc: 'nobits' }
  }
  if (k === 'inited' || k === 'rw data' || k === 'data') return { kind: 'data', alloc: 'load' }
  if (k === 'ro code' || k === 'rw code' || k === 'code') return { kind: byName === 'vectors' || /intvec|vect/i.test(name) ? 'vectors' : 'code', alloc: 'load' }
  /* const / ro data (IAR counts constant vector tables as read-only data) */
  if (byName === 'config') return { kind: byName, alloc: 'load' }
  return { kind: 'rodata', alloc: 'load' }
}

function targetFrom(text: string): TargetInfo {
  const t: TargetInfo = {}
  const ev: string[] = []
  const m = text.match(/IAR ELF Linker V[\d.]+(?:\/\w+)? for ([^\n]+?)\s{2,}/)
  const forWhat = m?.[1].trim() ?? ''
  if (forWhat) ev.push(`IAR ELF Linker for ${forWhat}`)
  if (/^ARM$/i.test(forWhat)) Object.assign(t, { arch: 'arm', archName: 'Arm', endian: 'little' })
  else if (/RX/i.test(forWhat)) Object.assign(t, { arch: 'rx', archName: 'Renesas RX', endian: 'little' })
  else if (/RH850/i.test(forWhat)) Object.assign(t, { arch: 'rh850', archName: 'Renesas RH850', endian: 'little' })
  else if (/RISC-V/i.test(forWhat)) Object.assign(t, { arch: 'riscv', archName: 'RISC-V', endian: 'little' })
  else if (/RL78/i.test(forWhat)) Object.assign(t, { arch: 'rl78', archName: 'Renesas RL78', endian: 'little' })
  else if (/MSP430/i.test(forWhat)) Object.assign(t, { arch: 'msp430', archName: 'MSP430', endian: 'little' })
  else if (/AVR/i.test(forWhat)) Object.assign(t, { arch: 'avr', archName: 'AVR', endian: 'little' })
  else if (/STM8/i.test(forWhat)) Object.assign(t, { arch: 'stm8', archName: 'STM8', endian: 'big' })
  else if (forWhat) t.archName = forWhat
  if (t.arch === 'arm') {
    const lib = text.match(/\b(?:dl|rt|m)(\d)(E?M)\w*\.a\b/)
    if (lib) {
      const v = lib[1] + lib[2]
      t.archName = v === '7EM' ? 'Arm Cortex-M4/M7 (Armv7E-M)' : v === '7M' ? 'Arm Cortex-M3/M4/M7 (Armv7-M)' : v === '6M' ? 'Arm Cortex-M0/M0+ (Armv6-M)' : v === '8M' ? 'Arm Cortex-M23/M33 (Armv8-M)' : t.archName
      ev.push(`runtime library ${lib[0]}`)
    }
  }
  const startup = text.match(/\bstartup_([a-z][a-z0-9_]+?)\.o\b/i)
  if (startup) {
    t.device = startup[1].replace(/_+$/, '').toUpperCase()
    ev.push(`startup object ${startup[0]}`)
  } else {
    const rh = text.match(/\b(rh850)[-_](u2a\d+|f1k\w*|e2\w*|d1\w*|c1\w*)/i)
    if (rh) t.device = `RH850/${rh[2].toUpperCase()}`
  }
  const out = text.match(/#\s+Output file\s+=\s*\n?#?\s*(\S+\.(?:out|elf))/)
  if (out) t.output = out[1]
  if (ev.length) t.evidence = ev
  return t
}

interface Group {
  label: string
  section: ParsedSection
  pendingName: string | null
}

export const iarParser: MapParser = {
  id: 'iar',
  name: 'IAR ILINK',
  detect: detectIar,
  parse(text: string, ctx: ParserContext): ParsedMap {
    const lines = splitLines(text)
    const warn = new WarningSink()
    const sections: ParsedSection[] = []
    const symbols: MapSymbol[] = []
    const totals: ReportedTotal[] = []
    const ranges: Array<{ label: string; from: number; to: number; ro: boolean; rw: boolean }> = []
    const libs = new Map<string, string>()
    const absoluteNames: string[] = []
    let block: 'none' | 'placement' | 'entries' = 'none'
    let directive = ''
    let directiveLabel = ''
    let inDirectives = false
    let group: Group | null = null
    let entryPending: string | null = null
    const n = lines.length
    const every = Math.max(1, Math.floor(n / 50))

    const flushDirective = () => {
      if (!directive) return
      const ro = /\{[^}]*\bro\b/.test(directive) || /\bro section\b|\breadonly\b/.test(directive)
      const rw = /\{[^}]*\b(rw|zi|block\s+\w*(STACK|HEAP))/i.test(directive)
      for (const m of directive.matchAll(RE_RANGE)) ranges.push({ label: directiveLabel, from: parseHex(m[1]), to: parseHex(m[2]), ro, rw })
      directive = ''
    }

    const addRow = (name: string, iarKind: string | undefined, addrText: string, sizeText: string, objText: string) => {
      if (!group) return
      if (/^<(Block|Init block)>$/.test(objText)) return // containers: their contents follow
      const address = parseHex(addrText)
      const size = parseHex(sizeText)
      const { kind, alloc } = kindOf(iarKind, name)
      const c: Contribution = { name, address, size, kind, alloc, attributes: iarKind }
      const obj = objText.match(/^(.+?)\s+\[(\d+)\]$/)
      if (obj) {
        c.object = obj[1]
        const lib = libs.get(obj[2])
        if (lib) c.library = lib
      } else if (/^- Linker created -$|^<.*>$/.test(objText)) {
        c.linkerGenerated = true
        if (/^<for /.test(objText)) c.name = `${name} ${objText}`
      } else if (objText) c.object = objText
      group.section.contributions.push(c)
    }

    /* the [n] = library table is printed at the end; read it first */
    for (let i = n - 1; i >= 0 && i > n - 4000; i--) {
      const m = lines[i].match(/^\[(\d+)\] = (.+?)\s*$/)
      if (m && /\.(a|lib|r\w\w)$/i.test(m[2])) libs.set(m[1], m[2])
    }

    for (let i = 0; i < n; i++) {
      if (ctx.progress && i % every === 0) ctx.progress(i / n)
      const l = lines[i]
      const star = l.match(/^\*\*\* (.+?)\s*$/)
      if (star) {
        flushDirective()
        block = star[1] === 'PLACEMENT SUMMARY' ? 'placement' : star[1] === 'ENTRY LIST' ? 'entries' : 'none'
        inDirectives = block === 'placement'
        group = null
        continue
      }
      const total = l.match(/^\s*([\d']+) bytes of (readonly|readwrite)\s+(code|data) memory(?: \(\+ ([\d']+) absolute\))?/)
      if (total) {
        const value = Number(total[1].replace(/'/g, ''))
        const what = `${total[2]} ${total[3]}`
        if (what === 'readonly code')
          totals.push({ key: 'iar.rocode', label: 'Read-only code memory', value, unit: 'bytes', tolerance: 16, raw: l.trim(), query: { kinds: ['vectors', 'code'] } })
        else if (what === 'readonly data')
          totals.push({ key: 'iar.rodata', label: 'Read-only data memory', value, unit: 'bytes', tolerance: 16, raw: l.trim(), query: { kinds: ['rodata', 'config', 'eeprom', 'other'] } })
        else if (what === 'readwrite data')
          totals.push({
            key: 'iar.rwdata',
            label: 'Read-write data memory',
            value,
            unit: 'bytes',
            tolerance: 16,
            raw: l.trim(),
            query: { kinds: ['data', 'bss', 'noinit', 'heap', 'stack'], excludeSections: absoluteNames },
          })
        continue
      }
      if (!l.trim()) continue

      if (block === 'placement') {
        if (inDirectives) {
          if (/^\s+Section\s+Kind\s+Address/.test(l)) {
            flushDirective()
            inDirectives = false
            continue
          }
          const lab = l.match(/^"([^"]+)":\s*(.*)$/)
          if (lab) {
            flushDirective()
            directiveLabel = lab[1]
            directive = lab[2]
          } else if (/^(define|initialize|do not initialize|keep|No sections matched)/.test(l.trim())) {
            flushDirective()
            directiveLabel = ''
          } else directive += ' ' + l.trim()
          continue
        }
        if (/^\s+-{3,}/.test(l) || /^\s+Section\s+Kind/.test(l)) continue
        if (/^Unused ranges:/.test(l)) {
          group = null
          block = 'none'
          continue
        }
        const g = l.match(RE_GROUP)
        if (g && !/^\s/.test(l)) {
          const label = g[1].replace(/^"|"$/g, '')
          const part = g[2] ? ` (part ${g[2]} of ${g[3]})` : ''
          const name = `${label}${part}`
          const section: ParsedSection = { name, space: 'mem', address: 0, size: parseHex(g[4]), contributions: [], group: label }
          if (/^Absolute sections/i.test(label)) absoluteNames.push(name)
          sections.push(section)
          group = { label, section, pendingName: null }
          continue
        }
        if (!group) continue
        if (RE_END.test(l)) {
          group.pendingName = null
          continue
        }
        if (group.pendingName) {
          const c = l.match(RE_CONT)
          if (c) {
            addRow(group.pendingName, c[1], c[2], c[4], c[5])
            group.pendingName = null
            continue
          }
          group.pendingName = null
        }
        const r = l.match(RE_ROW)
        if (r) {
          addRow(r[2], r[3], r[4], r[6], r[7])
          continue
        }
        const nameOnly = l.match(/^\s+(\S.*?)\s*$/)
        if (nameOnly) group.pendingName = nameOnly[1]
        continue
      }

      if (block === 'entries') {
        if (/^(Entry\s+Address|-{3,})/.test(l)) continue
        if (/^\[\d+\] = /.test(l)) {
          block = 'none'
          continue
        }
        let m = l.match(RE_ENTRY)
        let name: string | null = null
        let parts: string[] | null = null
        if (m && !/^\s/.test(l)) {
          name = m[1]
          parts = [m[2], m[3], m[4], m[5], m[6]]
        } else if (entryPending) {
          m = l.match(RE_ENTRY_CONT)
          if (m) {
            name = entryPending
            parts = [m[1], m[2], m[3], m[4], m[5]]
          }
        }
        entryPending = null
        if (!name || !parts) {
          if (!/^\s/.test(l) && /^\S+\s*$/.test(l)) entryPending = l.trim()
          continue
        }
        const [addrT, sizeT, type, scope, objT] = parts
        const sym: MapSymbol = { name, address: parseHex(addrT), binding: scope === 'Lc' ? 'local' : scope === 'Wk' ? 'weak' : 'global' }
        if (type) sym.type = type === 'Code' ? 'func' : 'object'
        if (sizeT && sizeT !== '--') {
          sym.size = parseHex(sizeT)
          sym.sizeSource = 'map'
        }
        if (/^- Linker created -$/.test(objT)) sym.linkerGenerated = true
        else {
          const o = objT.match(/^(.+?)\s+\[(\d+)\]$/)
          if (o) {
            sym.object = o[1]
            const lib = libs.get(o[2])
            if (lib) sym.library = lib
          } else if (objT) sym.object = objT
        }
        symbols.push(sym)
      }
    }

    if (!sections.length) throw new MapParseError('No PLACEMENT SUMMARY found in the IAR map (link with --map).')

    /* ── section bounds, kinds ── */
    for (const s of sections) {
      const cs = s.contributions
      if (cs.length) {
        s.address = Math.min(...cs.map((c) => c.address))
        const end = Math.max(...cs.map((c) => c.address + c.size))
        s.size = Math.max(s.size, end - s.address)
      }
      const bytes = new Map<SectionKind, number>()
      for (const c of cs) if (c.kind) bytes.set(c.kind, (bytes.get(c.kind) ?? 0) + c.size)
      let main: SectionKind = 'other'
      let best = -1
      for (const [k, v] of bytes) if (v > best) [main, best] = [k, v]
      s.kind = main
      s.alloc = cs.length && cs.every((c) => c.alloc === 'nobits') ? 'nobits' : 'load'
      for (const c of cs) {
        if (c.kind === s.kind) delete c.kind
        if (c.alloc === s.alloc) delete c.alloc
      }
    }

    /* ── regions from placement ranges ── */
    const regions: MemoryRegion[] = []
    const seen = new Set<string>()
    const used = new Map<string, number>()
    for (const r of ranges) {
      const key = `${r.from}-${r.to}`
      if (seen.has(key) || r.to < r.from) continue
      seen.add(key)
      if (!r.ro && !r.rw) {
        /* the directive only names blocks: decide by what was placed there */
        const inside = sections.filter((s) => s.address >= r.from && s.address <= r.to)
        const ramish = inside.some((s) => s.alloc === 'nobits' || ['data', 'bss', 'noinit', 'heap', 'stack'].includes(s.kind ?? ''))
        const romish = inside.some((s) => s.kind === 'code' || s.kind === 'rodata' || s.kind === 'vectors')
        r.ro = romish && !ramish
        r.rw = ramish && !romish
      }
      let base = /^[AP]\d+$/.test(r.label) || !r.label ? (r.rw && !r.ro ? 'RAM' : 'ROM') : r.label
      const count = (used.get(base) ?? 0) + 1
      used.set(base, count)
      if (count > 1) base = `${base} ${count}`
      regions.push({ name: base, space: 'mem', origin: r.from, length: r.to - r.from + 1, kind: r.rw && !r.ro ? 'ram' : r.ro && !r.rw ? 'flash' : undefined })
    }
    /* drop ranges entirely contained in another range of the same kind (e.g. "place at start of" sub-ranges) */
    const filtered = regions.filter((a) => !regions.some((b) => b !== a && b.origin <= a.origin && b.origin + b.length >= a.origin + a.length && (b.length > a.length || regions.indexOf(b) < regions.indexOf(a))))

    /* Thumb: code entry points have bit 0 set */
    const target = targetFrom(text)
    if (target.arch === 'arm') for (const y of symbols) if (y.type === 'func' && y.address & 1) y.address -= 1

    const version = text.match(/IAR ELF Linker V(\d+\.\d+\.\d+)/)?.[1]
    return {
      format: { id: 'iar', name: 'IAR ILINK', vendor: 'IAR Systems', version, confidence: 0 },
      target,
      regions: filtered,
      sections,
      symbols,
      reportedTotals: totals,
      warnings: warn.list(),
    }
  },
}
