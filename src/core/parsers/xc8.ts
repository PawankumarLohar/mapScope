/**
 * MPLAB XC8 (PIC10/12/16/18) and HI-TECH PICC/PICC-18 maps (hlink).
 *
 *   Machine type is 16F877A
 *                   Name                Link     Load   Length Selector   Space Scale
 *   dist/default/production/x.o                         ← object header, its psects below
 *                   maintext             469      469       8A      8D2       0
 *   TOTAL           Name                Link     Load   Length     Space
 *           CLASS   CODE
 *                   maintext             469      469       8A         0
 *   SEGMENTS        Name      Load    Length   Top    Selector   Space  Class     Delta
 *   UNUSED ADDRESS RANGES
 *           Name                Unused          Largest block    Delta
 *           CODE             0039-0203            1CB           2
 *                            0800-1FFF            800
 *                                     Symbol Table
 *   _main                 maintext     0469
 *   MODULE INFORMATION
 *           _gf_flexlcd_on   CODE   0307   0000   77
 *
 * Psects become sections (kind from name and class). Memory regions are the
 * extents of the allocatable classes (CODE, COMMON/COMRAM, BANKn, EEDATA,
 * CONFIG, IDLOC) built from used segments plus unused ranges; their used size
 * (extent minus unused ranges) is the cross-check. Program memory of
 * PIC10/12/16 is addressed in instruction words (12- or 14-bit).
 */
import { classifySectionName } from '../classify.ts'
import type { AddressSpace, MapParser, MapSymbol, MemoryRegion, ParsedMap, ParsedSection, ParserContext, SectionKind, TargetInfo } from '../model.ts'
import { MapParseError } from '../model.ts'
import { splitLines, WarningSink } from '../util.ts'

export function detectXc8(sample: string): number {
  const machine = /^Machine type is \w+/m.test(sample)
  if (/Microchip MPLAB XC8 (C )?Compiler/.test(sample) && (machine || /^TOTAL\s+Name\s+Link\s+Load/m.test(sample))) return 0.98
  if (/HI-TECH Software/.test(sample) && machine) return 0.96
  if (machine && /^TOTAL\s+Name\s+Link\s+Load\s+Length/m.test(sample)) return 0.94
  if (/^UNUSED ADDRESS RANGES\s*$/m.test(sample) && /^SEGMENTS\s+Name\s+Load\s+Length\s+Top/m.test(sample)) return 0.9
  return 0
}

const PROGRAM_CLASSES = /^(CODE|CONST|ENTRY|STRING|STRCODE|SMALLCONST|MEDIUMCONST|BIGCONST|CONFIG|IDLOC|IDATA|EEDATA_?ROM)$/
const RAM_REGION_CLASSES = /^(COMMON|COMRAM|BANK\d+)$/
const SKIP_CLASSES = /^(SFR\d*|RAM|BIGRAM|FARRAM|ABS1|HEAP|STACK|BIGSFR)$/

function kindFor(name: string, cls: string): SectionKind {
  const byName = classifySectionName(name)
  if (cls === 'CONFIG' || cls === 'IDLOC' || /^config$|^idloc$/i.test(name)) return 'config'
  if (cls === 'EEDATA' || /^eeprom_data$|^eedata$/i.test(name)) return 'eeprom'
  if (/^reset_vec$|^(int|intcode|intentry|init|end_init|powerup|reset_wrap|intcodelo|intcode_body)$/i.test(name)) return /^reset_vec$/.test(name) ? 'vectors' : 'code'
  if (cls === 'CODE') {
    if (/^idata|^idloc/i.test(name)) return 'rodata'
    if (/^(mediumconst|smallconst|const|strings?|jmp_tab)/i.test(name)) return 'rodata'
    return 'code'
  }
  if (cls === 'ENTRY') return 'code'
  if (/CONST|STRING|STRCODE/.test(cls)) return 'rodata'
  if (byName === 'stack' || byName === 'heap' || byName === 'noinit' || byName === 'bss' || byName === 'data') return byName
  if (/^cstack|^\?a/i.test(name)) return 'stack'
  if (/^nv/i.test(name)) return 'noinit'
  if (/^data/i.test(name)) return 'data'
  if (/^(bss|rbss|rdata|temp|intsave)/i.test(name)) return 'bss'
  return 'bss'
}

function wordBits(machine: string): number | null {
  const m = machine.toUpperCase()
  if (/^18/.test(m)) return null // PIC18: byte addressed
  if (/^(10F|12F5|16F5)/.test(m)) return 12 // baseline
  return 14 // mid-range / enhanced mid-range
}

export const xc8Parser: MapParser = {
  id: 'xc8',
  name: 'MPLAB XC8',
  detect: detectXc8,
  parse(text: string, ctx: ParserContext): ParsedMap {
    const lines = splitLines(text)
    const warn = new WarningSink()
    const machine = text.match(/^Machine type is (\w+)/m)?.[1] ?? ''
    const bits = wordBits(machine)
    const objectOf = new Map<string, string>() // "psect@link" → object
    const sections: Array<ParsedSection & { _class: string }> = []
    const segs: Array<{ name: string; load: number; len: number; cls: string; space: number }> = []
    const unused = new Map<string, Array<[number, number]>>()
    const symbols: MapSymbol[] = []
    const funcSizes = new Map<string, { size: number; module: string }>()
    let block: 'head' | 'objects' | 'total' | 'segments' | 'unused' | 'symbols' | 'modules' | 'none' = 'head'
    let curObject: string | null = null
    let curClass = ''
    let unusedClass = ''
    let module = ''
    const n = lines.length
    const every = Math.max(1, Math.floor(n / 50))

    for (let i = 0; i < n; i++) {
      if (ctx.progress && i % every === 0) ctx.progress(i / n)
      const l = lines[i]
      if (/^\s+Name\s+Link\s+Load\s+Length\s+Selector/.test(l)) {
        block = 'objects'
        continue
      }
      if (/^TOTAL\s+Name\s+Link/.test(l)) {
        block = 'total'
        continue
      }
      if (/^SEGMENTS\s+Name\s+Load/.test(l)) {
        block = 'segments'
        continue
      }
      if (/^UNUSED ADDRESS RANGES/.test(l)) {
        block = 'unused'
        continue
      }
      if (/^\s+Symbol Table\s*$/.test(l)) {
        block = 'symbols'
        continue
      }
      if (/^MODULE INFORMATION/.test(l)) {
        block = 'modules'
        continue
      }
      if (/^(Call graph|Data sizes|Auto Spaces|Pointer list|Critical Paths|Call Graph Tables|Address spaces|Microchip Technology|Estimated maximum stack depth)/.test(l)) {
        if (block !== 'modules') block = 'none'
        continue
      }
      if (!l.trim()) continue

      if (block === 'objects') {
        if (/^\S/.test(l)) {
          curObject = l.trim()
          continue
        }
        const m = l.match(/^\s+(\S+)\s+([0-9A-Fa-f]+)\s+([0-9A-Fa-f]+)\s+([0-9A-Fa-f]+)\s+([0-9A-Fa-f]+)\s+(\d+)/)
        if (m && curObject) {
          const key = `${m[1]}@${parseInt(m[2], 16)}`
          if (!objectOf.has(key)) objectOf.set(key, curObject)
        }
        continue
      }

      if (block === 'total') {
        const cls = l.match(/^\s+CLASS\s+(\S+)/)
        if (cls) {
          curClass = cls[1]
          continue
        }
        const m = l.match(/^\s+(\S+)\s+([0-9A-Fa-f]+)\s+([0-9A-Fa-f]+)\s+([0-9A-Fa-f]+)\s+(\d+)\s*$/)
        if (m && curClass) {
          const link = parseInt(m[2], 16)
          const load = parseInt(m[3], 16)
          const len = parseInt(m[4], 16)
          const s: ParsedSection & { _class: string } = { name: m[1], space: '', address: link, size: len, contributions: [], attributes: `class ${curClass}`, group: curClass, _class: curClass }
          if (load !== link && load !== 0) s.loadAddress = load
          sections.push(s)
        }
        continue
      }

      if (block === 'segments') {
        const m = l.match(/^\s+(\S+)\s+([0-9A-Fa-f]+)\s+([0-9A-Fa-f]+)\s+([0-9A-Fa-f]+)\s+([0-9A-Fa-f]+)\s+(\d+)\s+(\S+)/)
        if (m) segs.push({ name: m[1], load: parseInt(m[2], 16), len: parseInt(m[3], 16), cls: m[7], space: Number(m[6]) })
        continue
      }

      if (block === 'unused') {
        if (/^\s+Name\s+Unused/.test(l)) continue
        const first = l.match(/^\s+([A-Z]\w*)\s+([0-9A-Fa-f]+)-([0-9A-Fa-f]+)\s/)
        const more = first ? null : l.match(/^\s+([0-9A-Fa-f]+)-([0-9A-Fa-f]+)\s/)
        if (first) {
          unusedClass = first[1]
          unused.set(unusedClass, [...(unused.get(unusedClass) ?? []), [parseInt(first[2], 16), parseInt(first[3], 16)]])
        } else if (more && unusedClass) unused.get(unusedClass)!.push([parseInt(more[1], 16), parseInt(more[2], 16)])
        continue
      }

      if (block === 'symbols') {
        for (const m of l.matchAll(/(\S+)\s+(\(abs\)|\S+)\s+([0-9A-Fa-f]{2,})(?=\s|$)/g)) {
          const [, name, psect, value] = m
          if (psect === '(abs)' || /^\?\??_|^__(H|L|S|Q|Hspace|Lspace)/.test(name)) continue
          /* compiler/linker labels: end-of-function markers, psect bases, initialization entry points */
          const generated = psect.startsWith('__') || /^__(end_of_|size_of_|p[a-z]|stack|initialization|end_init|Lspace|Hspace)|^(start|end)_initialization$|^intlevel\d|^reset_vec$|^_?__(ram|rom)_?(start|end)/i.test(name)
          symbols.push({ name, address: parseInt(value, 16), binding: 'global', ...(generated ? { linkerGenerated: true } : {}) })
          const sym = symbols[symbols.length - 1] as MapSymbol & { _psect?: string }
          sym._psect = psect
        }
        continue
      }

      if (block === 'modules') {
        if (/^\S/.test(l) && !/^Module\s/.test(l)) {
          module = l.trim().replace(/ estimated size: \d+$/, '')
          continue
        }
        const m = l.match(/^\s+(\S+)\s+(\S+)\s+([0-9A-Fa-f]+)\s+([0-9A-Fa-f]+)\s+(\d+)\s*$/)
        if (m && module && module !== 'shared') funcSizes.set(m[1], { size: Number(m[5]), module })
      }
    }

    if (!sections.length) throw new MapParseError('No psect table ("TOTAL  Name  Link  Load  Length  Space") found in the XC8 map.')

    /* ── spaces ── */
    const spaceForClass = (cls: string): string => (cls === 'EEDATA' ? 'eeprom' : PROGRAM_CLASSES.test(cls) ? 'program' : 'data')
    const spaces: AddressSpace[] = [
      bits
        ? { id: 'program', name: 'Program memory', unit: 'word', bytesPerUnit: bits / 8, bitsPerUnit: bits }
        : { id: 'program', name: 'Program memory', unit: 'byte', bytesPerUnit: 1 },
      { id: 'data', name: 'Data memory', unit: 'byte', bytesPerUnit: 1 },
      { id: 'eeprom', name: 'EEPROM', unit: 'byte', bytesPerUnit: 1 },
    ]

    /* ── sections ── */
    const out: ParsedSection[] = []
    const indexOf = new Map<string, number>()
    for (const s of sections) {
      const cls = s._class
      if (SKIP_CLASSES.test(cls) && cls !== 'ABS1') continue
      s.space = spaceForClass(cls)
      s.kind = cls === 'ABS1' ? 'noinit' : kindFor(s.name, cls)
      s.alloc = ['bss', 'noinit', 'heap', 'stack'].includes(s.kind) ? 'nobits' : 'load'
      if (s.alloc !== 'load') delete s.loadAddress
      const obj = objectOf.get(`${s.name}@${s.address}`)
      if (s.size > 0) s.contributions.push({ name: s.name, address: s.address, size: s.size, ...(obj ? { object: obj } : { linkerGenerated: true }) })
      const { _class: _c, ...plain } = s
      indexOf.set(`${s.name}@${s.address}`, out.length)
      out.push(plain)
    }

    /* ── symbols: link to psects, function sizes from MODULE INFORMATION ── */
    const psectByName = new Map<string, ParsedSection>()
    for (const s of out) if (!psectByName.has(s.name)) psectByName.set(s.name, s)
    for (const y of symbols as Array<MapSymbol & { _psect?: string }>) {
      const p = y._psect ? psectByName.get(y._psect) : undefined
      delete y._psect
      if (p) {
        y.space = p.space
        if (p.kind === 'code' || p.kind === 'vectors') y.type = 'func'
        else if (p.kind !== 'config') y.type = 'object'
      } else y.space = 'data'
      const f = funcSizes.get(y.name)
      if (f) {
        y.size = f.size
        y.sizeSource = 'map'
        y.object = f.module
        y.type = 'func'
      }
    }

    /* ── regions: extents of allocatable classes ── */
    const extent = new Map<string, { lo: number; hi: number; unused: number }>()
    const grow = (cls: string, lo: number, hi: number, isUnused: boolean) => {
      const e = extent.get(cls) ?? { lo: Infinity, hi: -Infinity, unused: 0 }
      e.lo = Math.min(e.lo, lo)
      e.hi = Math.max(e.hi, hi)
      if (isUnused) e.unused += hi - lo + 1
      extent.set(cls, e)
    }
    for (const [cls, rs] of unused) for (const [a, b] of rs) grow(cls, a, b, true)
    for (const sg of segs) if (sg.len > 0) grow(sg.cls, sg.load, sg.load + sg.len - 1, false)
    for (const s of sections) if (s.size > 0 && !extent.has(s._class) && /^(CONFIG|IDLOC|EEDATA)$/.test(s._class)) grow(s._class, s.address, s.address + s.size - 1, false)

    const regions: MemoryRegion[] = []
    const wanted = (cls: string) => cls === 'CODE' || RAM_REGION_CLASSES.test(cls) || /^(EEDATA|CONFIG|IDLOC)$/.test(cls)
    for (const [cls, e] of extent) {
      if (!wanted(cls) || !Number.isFinite(e.lo)) continue
      const length = e.hi - e.lo + 1
      regions.push({
        name: cls === 'CODE' ? 'Program' : cls,
        space: spaceForClass(cls),
        origin: e.lo,
        length,
        kind: cls === 'CODE' ? 'flash' : cls === 'EEDATA' ? 'eeprom' : /CONFIG|IDLOC/.test(cls) ? 'flash' : 'ram',
        reportedUsed: unused.has(cls) ? length - e.unused : undefined,
        note: `Extent of linker class ${cls}`,
      })
    }
    /* contiguous RAM banks (PIC18 access RAM + banks) read better as one RAM region */
    const ram = regions.filter((r) => r.space === 'data').sort((a, b) => a.origin - b.origin)
    const merged: MemoryRegion[] = []
    for (const r of ram) {
      const last = merged[merged.length - 1]
      if (last && last.origin + last.length === r.origin) {
        last.length += r.length
        last.reportedUsed = last.reportedUsed !== undefined && r.reportedUsed !== undefined ? last.reportedUsed + r.reportedUsed : undefined
        last.note = `${last.note?.replace(/^Extent of linker class /, 'Linker classes ').replace(/^Linker classes (.*)$/, 'Linker classes $1')} + ${r.name}`
        last.name = 'RAM'
      } else merged.push({ ...r })
    }
    /* absolute variables (class ABS1) right after a bank's last used byte belong to that bank */
    for (const a of out.filter((x) => x.kind === 'noinit' && x.space === 'data' && x.size > 0)) {
      const r = merged.find((m) => a.address >= m.origin && a.address <= m.origin + m.length + 16)
      if (r && a.address + a.size > r.origin + r.length) {
        const grow = a.address + a.size - (r.origin + r.length)
        r.length += grow
        if (r.reportedUsed !== undefined) r.reportedUsed += grow
      }
    }
    const finalRegions = [...regions.filter((r) => r.space !== 'data'), ...merged]
    if (!finalRegions.length) warn.add('No unused-address table found; memory regions are inferred from the psects.')

    const target: TargetInfo = {
      arch: /^18/.test(machine) ? 'pic18' : 'pic16',
      archName: /^18/.test(machine) ? 'PIC18' : /^(10F|12F5|16F5)/.test(machine) ? 'PIC (baseline, 12-bit)' : /^1[26]F1\d{3}/.test(machine) ? 'PIC16 (enhanced mid-range)' : 'PIC16 (mid-range)',
      device: machine ? `PIC${machine.toUpperCase()}` : undefined,
      evidence: machine ? [`Machine type is ${machine}`] : undefined,
    }
    const version = text.match(/XC8 (?:C )?Compiler V(\d+\.\d+)/)?.[1]
    const hitech = /HI-TECH Software/.test(text.slice(0, 2000))
    return {
      format: { id: 'xc8', name: hitech ? 'HI-TECH PICC' : 'MPLAB XC8', vendor: 'Microchip', version, confidence: 0 },
      target,
      spaces,
      regions: finalRegions,
      sections: out,
      symbols,
      warnings: warn.list(),
    }
  },
}
