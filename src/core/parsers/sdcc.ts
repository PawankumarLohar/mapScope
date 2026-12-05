/**
 * SDCC / ASxxxx linker maps (sdld / aslink: 8051, HC08/S08, STM8, Z80, PDK …).
 *
 *   ASxxxx Linker V03.00 + NoICE + sdld,  page 1.
 *   Hexadecimal  [32-Bits]
 *   Area                                    Addr        Size        Decimal Bytes (Attributes)
 *   --------------------------------        ----        ----        ------- ----- ------------
 *   CSEG                                0000F821    00000564 =        1380. bytes (REL,CON,CODE)
 *         Value  Global                              Global Defined In Module
 *         -----  --------------------------------   ------------------------
 *   C:   0000F821  _main                              timer
 *
 * Every area becomes a section. On the 8051 (Harvard) the CODE / XDATA / BIT
 * attributes and the classic area names select the code, xdata, bit and
 * internal-data address spaces; other targets share one space. SDCC maps
 * declare no memory sizes, so regions are inferred from the areas.
 */
import type { AddressSpace, MapParser, MapSymbol, ParsedMap, ParsedSection, ParserContext, SectionKind, TargetInfo } from '../model.ts'
import { MapParseError } from '../model.ts'
import { splitLines, WarningSink } from '../util.ts'

export function detectSdcc(sample: string): number {
  if (/^ASxxxx Linker V\d/m.test(sample) || /^\s*ASlink\b/m.test(sample)) return 0.97
  if (/^Area\s+Addr\s+Size\s+Decimal Bytes \(Attributes\)/m.test(sample)) return 0.95
  if (/\bbytes \((REL|ABS),(CON|OVR)(,[A-Z]+)?\)/.test(sample) && /Global Defined In Module/.test(sample)) return 0.9
  return 0
}

const RE_AREA = /^(\S.*?)\s+([0-9A-Fa-f]{4,8})\s+([0-9A-Fa-f]{4,8})\s+=\s+(\d+)\.\s+bytes\s+\(([^)]*)\)/
const RE_SYM = /^\s*(?:([A-Z]):)?\s+([0-9A-Fa-f]{4,8})\s+(\S+)(?:\s+(\S+))?\s*$/

function kindOf(area: string, attrs: string): SectionKind {
  const a = area.replace(/^_+/, '').toUpperCase()
  if (/^(CODEIVT\d*|INTV|VECTORS?|HEADER\d*|IVT)$/.test(a)) return 'vectors'
  if (/^(SSEG|STACK)$/.test(a)) return 'stack'
  if (/^HEAP$/.test(a)) return 'heap'
  if (/^(XISEG|INITIALIZED|IDATA_INIT|DATA_INIT)$/.test(a)) return 'data'
  if (/^(CONST|XINIT|INITIALIZER|CABS|RODATA|STRINGS?)$/.test(a)) return 'rodata'
  if (/^(CSEG|CODE|HOME|GSINIT\d*|GSFINAL|RSEG|TEXT|BOOT|INTERRUPT|SEG\d*)$/.test(a) || /\bCODE\b/.test(attrs)) return 'code'
  if (/^(DSEG|DATA|OSEG|ISEG|XSEG|PSEG|BSEG|BSS|REG_BANK_\d|BIT_BANK|OVERLAY|UDATA|ZP|ZEROPAGE)$/.test(a)) return 'bss'
  return 'other'
}

export const sdccParser: MapParser = {
  id: 'sdcc',
  name: 'SDCC (ASxxxx linker)',
  detect: detectSdcc,
  parse(text: string, ctx: ParserContext): ParsedMap {
    const lines = splitLines(text)
    const warn = new WarningSink()
    const areas: Array<{ name: string; addr: number; size: number; attrs: string }> = []
    const symbols: Array<MapSymbol & { _area: number; _space?: string }> = []
    let cur = -1
    const n = lines.length
    const every = Math.max(1, Math.floor(n / 50))

    for (let i = 0; i < n; i++) {
      if (ctx.progress && i % every === 0) ctx.progress(i / n)
      const l = lines[i]
      if (!l.trim() || /^(ASxxxx Linker|Hexadecimal|Octal|Decimal|Area\s+Addr|-{4,}|\s+Value\s+Global|\s+-----)/.test(l)) continue
      const a = l.match(RE_AREA)
      if (a) {
        areas.push({ name: a[1].replace(/^\.\s+/, '').trim(), addr: parseInt(a[2], 16), size: parseInt(a[3], 16), attrs: a[5] })
        cur = areas.length - 1
        continue
      }
      if (/^(Files Linked|User Base Address|Lower Boundary|Upper Boundary|Unresolved|Memory Summary|Name\s+Start)/.test(l.trim())) {
        cur = -1
        continue
      }
      const s = l.match(RE_SYM)
      if (s && cur >= 0) {
        const name = s[3]
        if (/^[ls]_|^\.__\.|^\.__/.test(name)) continue // l_AREA / s_AREA bounds
        symbols.push({ name, address: parseInt(s[2], 16), binding: 'global', object: s[4] ? `${s[4]}.rel` : undefined, _area: cur, _space: s[1] })
      }
    }

    if (!areas.length) throw new MapParseError('No "Area  Addr  Size" table found in the SDCC map.')

    const is8051 = areas.some((a) => /^(ISEG|BSEG|PSEG|REG_BANK_\d|XSEG|IABS|XABS|DABS|BIT_BANK)$/.test(a.name) || /\b(XDATA|BIT)\b/.test(a.attrs)) && !areas.some((a) => /^CODEIVT/.test(a.name))
    const spaceOf = (name: string, attrs: string): string => {
      if (!is8051) return 'mem'
      if (/\bCODE\b/.test(attrs) || /^(CSEG|CONST|XINIT|HOME|GSINIT\d*|GSFINAL|CABS|RSEG|INTV)$/.test(name)) return 'code'
      if (/\bXDATA\b/.test(attrs) || /^(XSEG|PSEG|XISEG|XABS|XSTACK|HEAP)$/.test(name)) return 'xdata'
      if (/\bBIT\b/.test(attrs) || /^(BSEG|BIT_BANK)$/.test(name)) return 'bit'
      return 'data'
    }
    const spaces: AddressSpace[] | undefined = is8051
      ? [
          { id: 'code', name: 'Code memory', unit: 'byte', bytesPerUnit: 1 },
          { id: 'data', name: 'Internal data', unit: 'byte', bytesPerUnit: 1 },
          { id: 'xdata', name: 'External data (xdata)', unit: 'byte', bytesPerUnit: 1 },
          { id: 'bit', name: 'Bit memory', unit: 'bit', bytesPerUnit: 0.125, bitsPerUnit: 1 },
        ]
      : undefined

    const sections: ParsedSection[] = []
    const areaToSection = new Map<number, number>()
    areas.forEach((a, idx) => {
      if (a.size <= 0) return
      /* absolute areas are listed at base 0; their real address is set by .org inside and is not in the map */
      if (/\bABS\b/.test(a.attrs) && a.addr === 0) {
        warn.add(`${a.name}: absolute area of ${a.size} bytes; its address is not listed in the map`)
        return
      }
      const kind = kindOf(a.name, a.attrs)
      const s: ParsedSection = {
        name: a.name,
        space: spaceOf(a.name, a.attrs),
        address: a.addr,
        size: a.size,
        kind,
        alloc: ['bss', 'noinit', 'heap', 'stack'].includes(kind) ? 'nobits' : 'load',
        attributes: a.attrs,
        contributions: [],
      }
      areaToSection.set(idx, sections.length)
      sections.push(s)
    })

    /* symbols: space, type, contributions by module */
    const out: MapSymbol[] = []
    for (const y of symbols) {
      const secIdx = areaToSection.get(y._area)
      const { _area: _a, _space: _s, ...sym } = y
      if (secIdx === undefined) continue // ABS (register / SFR definitions)
      const sec = sections[secIdx]
      sym.space = sec.space
      sym.section = secIdx
      sym.type = sec.kind === 'code' || sec.kind === 'vectors' ? 'func' : 'object'
      out.push(sym)
    }
    /* per-module contributions: symbols sorted by address split the area */
    sections.forEach((s, idx) => {
      const syms = out.filter((y) => y.section === idx).sort((a, b) => a.address - b.address)
      let lastObj: string | undefined
      for (const y of syms) {
        if (!y.object || y.object === lastObj) continue
        s.contributions.push({ name: s.name, address: y.address, size: 0, object: y.object })
        lastObj = y.object
      }
      for (let k = 0; k < s.contributions.length; k++) {
        const c = s.contributions[k]
        const end = k + 1 < s.contributions.length ? s.contributions[k + 1].address : s.address + s.size
        c.size = Math.max(0, end - c.address)
      }
      if (s.contributions.length && s.contributions[0].address > s.address) {
        s.contributions.unshift({ name: s.name, address: s.address, size: s.contributions[0].address - s.address, linkerGenerated: true })
      }
      for (const y of syms) delete y.section
    })

    const names = new Set(areas.map((a) => a.name))
    const target: TargetInfo = names.has('CODEIVT') || [...names].some((x) => /^CODEIVT/.test(x))
      ? { arch: 'hc08', archName: 'Freescale HC08 / S08', endian: 'big' }
      : is8051
        ? { arch: '8051', archName: 'Intel 8051 (MCS-51)', endian: 'little' }
        : names.has('_HEADER') || names.has('_CODE')
          ? { arch: 'z80', archName: 'Z80 / Game Boy (SM83)', endian: 'little' }
          : names.has('INITIALIZER') || names.has('INITIALIZED')
            ? { arch: 'stm8', archName: 'STM8', endian: 'big' }
            : {}
    const dev = text.match(/\b(mc68hc908\w+|stm8s\d+\w*|cc25\d\d|ch55\d|efm8\w+|at89\w+|n76e\d+)\b/i)
    if (dev) target.device = dev[1].toUpperCase()
    const version = text.match(/ASxxxx Linker V(\d+\.\d+)/)?.[1]

    return {
      format: { id: 'sdcc', name: 'SDCC (sdld)', vendor: 'SDCC', version, confidence: 0 },
      target,
      spaces,
      regions: [],
      sections,
      symbols: out,
      warnings: warn.list(),
    }
  },
}
