/**
 * Texas Instruments linker maps: TI ARM (armcl), TI Arm Clang (tiarmclang),
 * MSP430 (cl430), C2000 (cl2000), C6000 (cl6x), C5500, PRU.
 *
 *   MEMORY CONFIGURATION
 *            name            origin    length      used     unused   attr    fill
 *   ----------------------  --------  ---------  --------  --------  ----  --------
 *   PAGE 0:                                         (C2000 only)
 *     FLASH                 00000000   00040000  00002260  0003dda0  R  X
 *
 *   SECTION ALLOCATION MAP
 *    output                                  attributes/
 *   section   page    origin      length       input sections
 *   .text      0    0000026c    00001ef0
 *                     0000026c    000001b6     rtsv7M4.lib : fd_add_t2.asm.obj (.text)
 *                     00000422    0000000a                 : boot.obj (.text)      ← library carried over
 *   .bss       0    20000200    00000015     UNINITIALIZED
 *                     20000200    00000004     (.common:ui32Status)
 *   TIMER0_A1                                 ← long names wrap; the next line starts with "*"
 *   *          0    0000fff0    00000002
 *
 *   GLOBAL SYMBOLS: SORTED BY Symbol Address
 *
 * Memory "used" columns become region reportedUsed (auto-checked); the
 * MODULE SUMMARY "Grand Total" (code / ro data / rw data) becomes reported
 * totals. C2000/C5500 are word addressed: one address space per PAGE, 16-bit
 * address units.
 */
import { classifySection, classifySectionName } from '../classify.ts'
import type { AddressSpace, Contribution, MapParser, MapSymbol, MemoryRegion, ParsedMap, ParsedSection, ParserContext, ReportedTotal, RegionKind, SectionKind, TargetInfo } from '../model.ts'
import { MapParseError } from '../model.ts'
import { splitLines, WarningSink } from '../util.ts'

export function detectTi(sample: string): number {
  if (/^\s*(TI ARM|TI ARM Clang|MSP430|TMS320C\w+|PRU|ARP32|C2000|TMS470) Linker\b/m.test(sample)) return 0.99
  if (/^SECTION ALLOCATION MAP\s*$/m.test(sample) && /^MEMORY CONFIGURATION\s*$/m.test(sample)) return 0.95
  if (/^GLOBAL SYMBOLS: SORTED (ALPHABETICALLY BY Name|BY Symbol Address)/m.test(sample)) return 0.9
  return 0
}

const H = '[0-9a-fA-F]{4,16}'
const RE_REGION = new RegExp(`^\\s+(\\S+)\\s+(${H})\\s+(${H})\\s+(${H})\\s+(${H})\\s*(\\S*(?:\\s+\\S)*)?`)
const RE_OUT = new RegExp(`^(\\S+)\\s+(?:(\\d+)\\s+)?(${H})\\s+(${H})\\s*(.*?)\\s*$`)
const RE_OUT_CONT = new RegExp(`^\\*\\s+(?:(\\d+)\\s+)?(${H})\\s+(${H})\\s*(.*?)\\s*$`)
const RE_IN = new RegExp(`^\\s+(${H})\\s+(${H})\\s+(.*?)\\s*$`)

function hex(s: string): number {
  return parseInt(s, 16)
}

function targetFrom(header: string, text: string): { target: TargetInfo; wordAddressed: boolean; name: string; version?: string } {
  const m = header.match(/^\s*((?:TI ARM Clang|TI ARM|MSP430|TMS320C\w+|PRU|ARP32|TMS470) Linker)\s+(?:\w+\s+)?v?([\d.A-Z]+)?/m)
  const linker = m?.[1] ?? 'TI linker'
  const version = m?.[2]
  const t: TargetInfo = { evidence: m ? [m[0].trim()] : [] }
  let wordAddressed = false
  if (/ARM|TMS470/.test(linker)) Object.assign(t, { arch: 'arm', archName: 'Arm', endian: 'little' })
  else if (/MSP430/.test(linker)) Object.assign(t, { arch: 'msp430', archName: 'MSP430', endian: 'little' })
  else if (/C2000|C28/.test(linker)) {
    Object.assign(t, { arch: 'c2000', archName: 'TI C2000 (C28x)', endian: 'little' })
    wordAddressed = true
  } else if (/C55/.test(linker)) {
    Object.assign(t, { arch: 'c5500', archName: 'TI C55x DSP', endian: 'big' })
    wordAddressed = true
  } else if (/C6/.test(linker)) Object.assign(t, { arch: 'c6000', archName: 'TI C6000 DSP', endian: 'little' })
  else if (/PRU/.test(linker)) Object.assign(t, { arch: 'pru', archName: 'TI PRU', endian: 'little' })
  if (t.arch === 'arm') {
    const lib = text.match(/rtsv(\d)(M\d|R\d|A\d)?_\w*\.lib/)
    if (lib) t.archName = lib[2]?.startsWith('M') ? `Arm Cortex-${lib[2]}` : lib[2]?.startsWith('R') ? `Arm Cortex-${lib[2]}` : t.archName
    if (/\.r5f\.|r5f/i.test(text.slice(0, 200_000))) t.archName = 'Arm Cortex-R5F'
    else if (/xwr1[4-8]|iwr1[4-8]|awr1[4-8]/i.test(text.slice(0, 200_000)) && t.archName === 'Arm') t.archName = 'Arm Cortex-R4F'
  }
  const dev =
    text.match(/\b(tm4c\w+?)_startup/i) ??
    text.match(/\b(msp430\w+)\.cmd/i) ??
    text.match(/\b(am\d{3}\w?|awr\d{4}|iwr\d{4}|xwr\d{2}xx|f28\d{3}\w*|cc\d{4}\w*)\b/i)
  if (dev) t.device = dev[1].toUpperCase()
  const out = text.match(/OUTPUT FILE NAME:\s+<([^>]+)>/)
  if (out) t.output = out[1]
  const entry = text.match(/ENTRY POINT SYMBOL: "([^"]+)"\s+address: ([0-9a-fA-F]+)/)
  if (entry) t.entry = { symbol: entry[1], address: hex(entry[2]) & (t.arch === 'arm' ? ~1 : ~0) }
  return { target: t, wordAddressed, name: linker, version }
}

function regionKind(name: string, attr: string): RegionKind | undefined {
  const n = name.toUpperCase()
  if (/^(SFR|PERIPHERALS?|PERIPH|REGS?|IO)/.test(n)) return 'other'
  if (/^INT\d+$|^RESET$|VECT/.test(n)) return 'flash'
  if (/FLASH|ROM|OTP|INFO|BOOT|FRAM/.test(n)) return n.includes('RAM') && !n.includes('FRAM') ? 'ram' : 'flash'
  if (/RAM|L2|MSMC|DDR|SRAM|TCM|OCMC/.test(n)) return 'ram'
  void attr
  return undefined
}

export const tiParser: MapParser = {
  id: 'ti',
  name: 'TI linker',
  detect: detectTi,
  parse(text: string, ctx: ParserContext): ParsedMap {
    const lines = splitLines(text)
    const warn = new WarningSink()
    const { target, wordAddressed, name: linkerName, version } = targetFrom(text.slice(0, 2000), text)
    const regions: MemoryRegion[] = []
    const sections: Array<ParsedSection & { _attrs: string }> = []
    const symbols: MapSymbol[] = []
    const totals: ReportedTotal[] = []
    const pages = new Set<number>()
    const memoryPages = new Set<number>()
    let block: 'none' | 'memory' | 'sections' | 'symbols' | 'summary' = 'none'
    let page = 0
    let sec: (ParsedSection & { _attrs: string }) | null = null
    let pendingOut: string | null = null
    let lastLib: string | undefined
    let symbolsDone = false
    const n = lines.length
    const every = Math.max(1, Math.floor(n / 50))
    /* separate address spaces when word addressed, or when the memory map has several PAGEs */
    const multiPage = /^PAGE [1-9]\d*:/m.test(text.slice(0, 200_000))
    const paged = wordAddressed || multiPage
    const spaceOf = (p: number) => (paged ? `page${p}` : 'mem')

    const startSection = (name: string, pageText: string | undefined, origin: string, length: string, attrs: string) => {
      const p = pageText ? Number(pageText) : 0
      if (paged) pages.add(p)
      const s: ParsedSection & { _attrs: string } = { name, space: spaceOf(p), address: hex(origin), size: hex(length), contributions: [], _attrs: attrs, attributes: attrs || undefined }
      const run = attrs.match(/RUN ADDR = ([0-9a-fA-F]+)/)
      if (run) {
        s.loadAddress = s.address
        s.address = hex(run[1])
      }
      sections.push(s)
      sec = s
      lastLib = undefined
    }

    for (let i = 0; i < n; i++) {
      if (ctx.progress && i % every === 0) ctx.progress(i / n)
      const l = lines[i]
      if (/^MEMORY CONFIGURATION\s*$/.test(l)) {
        block = 'memory'
        continue
      }
      if (/^SECTION ALLOCATION MAP\s*$/.test(l)) {
        block = 'sections'
        continue
      }
      if (/^MODULE SUMMARY\s*$/.test(l)) {
        block = 'summary'
        continue
      }
      if (/^GLOBAL SYMBOLS: SORTED BY Symbol Address/.test(l)) {
        block = symbolsDone ? 'none' : 'symbols'
        continue
      }
      if (/^(SEGMENT ALLOCATION MAP|LINKER GENERATED|GLOBAL SYMBOLS: SORTED ALPHABETICALLY|FAR CALL TRAMPOLINES|VENEERS|SEGMENT ATTRIBUTES|CALLGRAPH|GLOBAL DATA SYMBOLS)/.test(l)) {
        block = 'none'
        continue
      }
      if (!l.trim()) continue

      if (block === 'memory') {
        const pg = l.match(/^PAGE (\d+):/)
        if (pg) {
          page = Number(pg[1])
          continue
        }
        const m = l.match(RE_REGION)
        if (!m || /^-+$/.test(m[1])) continue
        if (paged) pages.add(page)
        memoryPages.add(page)
        regions.push({
          name: m[1],
          space: spaceOf(page),
          origin: hex(m[2]),
          length: hex(m[3]),
          reportedUsed: hex(m[4]),
          attributes: m[6]?.trim() || undefined,
          kind: regionKind(m[1], m[6] ?? ''),
          page: paged ? page : undefined,
        })
        continue
      }

      if (block === 'sections') {
        if (/^\s*(output|section|--------)\b/.test(l)) continue
        if (l[0] !== ' ' && l[0] !== '\t') {
          const cont = l.match(RE_OUT_CONT)
          if (cont && pendingOut) {
            startSection(pendingOut, cont[1], cont[2], cont[3], cont[4])
            pendingOut = null
            continue
          }
          const m = l.match(RE_OUT)
          if (m) {
            startSection(m[1], m[2], m[3], m[4], m[5])
            pendingOut = null
            continue
          }
          const only = l.match(/^(\S+)\s*$/)
          if (only) pendingOut = only[1]
          continue
        }
        const m = l.match(RE_IN)
        if (!m || !sec) continue
        const s = sec as ParsedSection
        const address = hex(m[1])
        const size = hex(m[2])
        const rest = m[3]
        if (/^--HOLE--/.test(rest)) {
          s.contributions.push({ name: '*fill*', address, size, fill: true })
          continue
        }
        const common = rest.match(/^\(\.common:(.+)\)$/)
        if (common) {
          s.contributions.push({ name: `.common:${common[1]}`, address, size })
          symbols.push({ name: common[1], address, size, sizeSource: 'map', type: 'object', binding: 'global' })
          continue
        }
        const parts = rest.match(/^(?:(.*?)\s*:\s+)?(.*?)\s*\(([^()]*)\)\s*$/)
        const c: Contribution = { name: parts ? parts[3] : rest, address, size }
        if (parts) {
          const libPart = parts[1]
          if (libPart !== undefined) {
            if (libPart.trim()) lastLib = libPart.trim()
            c.library = lastLib
          } else lastLib = undefined
          if (parts[2]) c.object = parts[2]
          else c.linkerGenerated = true
        } else c.linkerGenerated = true
        s.contributions.push(c)
        continue
      }

      if (block === 'summary') {
        const g = l.match(/Grand Total:\s+(\d+)\s+(\d+)\s+(\d+)/)
        if (g) {
          const unit = wordAddressed ? 'words' : 'bytes'
          const tol = (v: number) => Math.max(16, Math.round(v * 0.01))
          /* C6000 vector tables hold branch instructions: TI counts them as code */
          const vecIsCode = target.arch === 'c6000'
          /* code copied to fast RAM is counted at its load and its run address */
          totals.push({ key: 'ti.code', label: 'Code (module summary)', value: Number(g[1]), unit, tolerance: tol(Number(g[1])), query: { kinds: vecIsCode ? ['code', 'vectors'] : ['code'], role: 'both' } })
          totals.push({ key: 'ti.rodata', label: 'Read-only data (module summary)', value: Number(g[2]), unit, tolerance: tol(Number(g[2])), query: { kinds: vecIsCode ? ['rodata', 'config', 'other'] : ['vectors', 'rodata', 'config', 'other'] } })
          totals.push({ key: 'ti.rwdata', label: 'Read-write data (module summary)', value: Number(g[3]), unit, tolerance: tol(Number(g[3])), query: { kinds: ['data', 'bss', 'noinit', 'heap', 'stack'] } })
        }
        continue
      }

      if (block === 'symbols') {
        if (/^\[\d+ symbols\]/.test(l)) {
          block = 'none'
          symbolsDone = true
          continue
        }
        const m = l.match(new RegExp(`^(?:(\\d+)\\s+)?(${H})\\s+(\\S.*?)\\s*$`))
        if (!m || /^(page|address)\b/.test(l.trim())) continue
        const sym: MapSymbol = { name: m[3], address: hex(m[2]), binding: 'global' }
        if (paged) sym.space = spaceOf(m[1] ? Number(m[1]) : 0)
        if (/^__TI_|^C\$\$|^SHT\$\$|^__(STACK|SYSMEM)_|^binit$|^\$|^___?(text|data|bss|etext|edata|end|cinit|pinit)__$|^__c_args__/.test(sym.name)) sym.linkerGenerated = true
        symbols.push(sym)
      }
    }

    if (!sections.length) throw new MapParseError('No SECTION ALLOCATION MAP found in the TI map.')

    /* ── classification ── */
    const vectorRegion = (addr: number, space: string) =>
      regions.some((r) => r.space === space && addr >= r.origin && addr < r.origin + r.length && /^INT\d+$|^RESET$|VECT/i.test(r.name))
    for (const s of sections) {
      const attrs = s._attrs
      let kind: SectionKind = /^\.vecs$|^\.?vectors?$|^\.intvecs$|^\.resetVecs$/i.test(s.name) ? 'vectors' : classifySection(s.name)
      if (kind === 'other' && (s.contributions.some((c) => /^\.int\d+$|^\.reset$|^\.intvecs?$/.test(c.name)) || vectorRegion(s.address, s.space))) kind = 'vectors'
      let mixed = false
      if (kind === 'other') {
        /* custom sections ("GROUP"s of library code and constants): classify by input sections */
        const bytes = new Map<SectionKind, number>()
        for (const c of s.contributions) {
          if (c.fill || c.size <= 0) continue
          const ck = classifySectionName(c.name.split(':')[0])
          if (ck !== 'other' && ck !== 'debug') bytes.set(ck, (bytes.get(ck) ?? 0) + c.size)
        }
        let best = 0
        for (const [k, v] of bytes) if (v > best) [kind, best] = [k, v]
        mixed = bytes.size > 1
      }
      let alloc: ParsedSection['alloc'] = kind === 'debug' ? 'noalloc' : ['bss', 'noinit', 'heap', 'stack'].includes(kind) ? 'nobits' : 'load'
      if (/COPY SECTION|DSECT/.test(attrs)) {
        alloc = 'noalloc'
        kind = 'debug'
      } else if (/UNINITIALIZED|NOLOAD/.test(attrs)) {
        alloc = 'nobits'
        if (!['bss', 'noinit', 'heap', 'stack'].includes(kind)) kind = kind === 'data' || kind === 'rodata' || kind === 'other' ? 'bss' : kind
      }
      s.kind = kind
      s.alloc = alloc
      if (alloc !== 'load') delete s.loadAddress
      /* contributions of a different kind (".const" inside ".text" …) */
      if (alloc !== 'noalloc') {
        for (const c of s.contributions) {
          if (c.fill || c.kind) continue
          const ck = classifySectionName(c.name.split(':')[0])
          if (ck !== 'other' && ck !== 'debug' && ck !== kind && alloc === 'load' && (mixed || (['code', 'rodata', 'vectors'].includes(ck) && ['code', 'rodata', 'vectors'].includes(kind)))) c.kind = ck
        }
      }
    }

    /* Thumb functions are listed with bit 0 set */
    if (target.arch === 'arm') {
      const code = sections.filter((s) => s.kind === 'code' || s.kind === 'vectors')
      for (const y of symbols) {
        if (!(y.address & 1)) continue
        if (code.some((s) => y.address > s.address && y.address < s.address + s.size)) {
          y.address -= 1
          y.type = 'func'
        }
      }
    }

    /* the same region name on several PAGEs ("L3SRAM" on PAGE 0 and 1) must stay distinguishable */
    const nameCount = new Map<string, number>()
    for (const r of regions) nameCount.set(r.name, (nameCount.get(r.name) ?? 0) + 1)
    for (const r of regions) if ((nameCount.get(r.name) ?? 0) > 1 && r.page !== undefined) r.name = `${r.name} (PAGE ${r.page})`

    /* the module summary only counts sections that have input sections (plus .stack/.sysmem) */
    const reservationOnly = sections.filter((s) => s.size > 0 && s.contributions.every((c) => c.fill) && !/^\.(stack|sysmem|esysmem|heap)$/.test(s.name)).map((s) => s.name)
    for (const t of totals) if (t.key === 'ti.rwdata' && t.query) t.query.excludeSections = reservationOnly

    const spaces: AddressSpace[] | undefined = paged
      ? [...new Set([...pages, ...memoryPages])].sort().map((p) =>
          wordAddressed
            ? { id: `page${p}`, name: p === 0 ? 'Program (PAGE 0)' : p === 1 ? 'Data (PAGE 1)' : `PAGE ${p}`, unit: 'word', bytesPerUnit: 2, bitsPerUnit: 16 }
            : { id: `page${p}`, name: `PAGE ${p}`, unit: 'byte', bytesPerUnit: 1 },
        )
      : undefined

    return {
      format: { id: 'ti', name: linkerName.replace(/ Linker$/, ' linker'), vendor: 'Texas Instruments', version, confidence: 0 },
      target,
      spaces,
      regions,
      sections: sections.map(({ _attrs: _a, ...s }) => s),
      symbols,
      reportedTotals: totals,
      warnings: warn.list(),
    }
  },
}
