/**
 * Arm Compiler / Keil MDK armlink map parser (`--map --symbols --list=x.map`,
 * the "Listings/*.map" file of µVision). Covers ARM Linker 4.x/5.x
 * ("Base Addr" tables) and Arm Compiler 5/6 ("Exec Addr  Load Addr" tables).
 *
 *   Load Region LR_IROM1 (Base: 0x08000000, Size: 0x00003cc8, Max: 0x00020000, ABSOLUTE, COMPRESSED[0x00003b6c])
 *     Execution Region ER_IROM1 (Exec base: 0x08000000, Load base: 0x08000000, Size: 0x00003a84, Max: 0x00020000, ABSOLUTE)
 *     Exec Addr    Load Addr    Size         Type   Attr      Idx    E Section Name        Object
 *     0x08000000   0x08000000   0x000000ec   Data   RO            3    RESET               startup_stm32f103xb.o
 *     0x2000000c        -       0x00000060   Zero   RW            5    .bss                main.o
 *
 * Model: every execution region becomes one (heterogeneous) section whose
 * contributions carry their own kind (Code/RO data/RW data/ZI). Load regions
 * become non-volatile memory regions and execution regions outside every
 * load region become RAM regions; "Max: 0xffffffff" means no stated capacity.
 * The "Total RO/RW/ROM Size" lines become cross-checked reported totals.
 */
import { classifySectionName } from '../classify.ts'
import type {
  Contribution,
  MapParser,
  MapSymbol,
  MemoryRegion,
  ParsedMap,
  ParsedSection,
  ParserContext,
  ReportedTotal,
  SectionKind,
  TargetInfo,
} from '../model.ts'
import { MapParseError } from '../model.ts'
import { splitLines, WarningSink } from '../util.ts'

export function detectArmlink(sample: string): number {
  if (/^\s*Component: (ARM|Arm) Compiler.*Tool: armlink/m.test(sample)) return 0.98
  if (/^\s*ARM Linker, \d/m.test(sample)) return 0.97
  if (/^\s*Execution Region \S+ \((Exec base|Base): 0x/m.test(sample)) return 0.95
  if (/^\s*Image Symbol Table\s*$/m.test(sample) && /^\s*Memory Map of the image\s*$/m.test(sample)) return 0.92
  if (/^\s*Total (RO|RW|ROM)\s+Size \(/m.test(sample)) return 0.9
  if (/^Section Cross References\s*$/m.test(sample) && /\brefers to\b/.test(sample)) return 0.6
  return 0
}

const UNBOUNDED = 0xffffffff

interface LoadRegion {
  name: string
  base: number
  size: number
  max: number
  compressed?: number
  execs: ExecRegion[]
}

interface ExecRegion {
  name: string
  base: number
  load?: number
  size: number
  max: number
  compressed?: number
  attrs: string
  section: ParsedSection
  rwImageEnd: number
}

const HEX = /0x[0-9a-fA-F]+/
const RE_LOAD = /^\s*Load Region (\S+) \(Base: (0x[0-9a-fA-F]+), Size: (0x[0-9a-fA-F]+), Max: (0x[0-9a-fA-F]+)(.*)\)\s*$/
const RE_EXEC_NEW = /^\s*Execution Region (\S+) \(Exec base: (0x[0-9a-fA-F]+), Load base: (0x[0-9a-fA-F]+|-), Size: (0x[0-9a-fA-F]+), Max: (0x[0-9a-fA-F]+)(.*)\)\s*$/
const RE_EXEC_OLD = /^\s*Execution Region (\S+) \(Base: (0x[0-9a-fA-F]+), Size: (0x[0-9a-fA-F]+), Max: (0x[0-9a-fA-F]+)(.*)\)\s*$/
const RE_SYMBOL = /^\s{4}(\S(?:.*?\S)?)\s+(0x[0-9a-fA-F]+)\s+(?:(Ov)\s+)?(Thumb Code|ARM Code|Code|Data|Number|Section)\s+(\d+)\s+(.*?)\s*$/
const RE_TOTAL = /^\s*Total (RO|RW|ROM)\s+Size \(([^)]*)\)\s+(\d+)/

function parseHexStr(s: string): number {
  return parseInt(s.slice(2), 16)
}

/** "c_w.l(__main.o)" / "mylib.lib(x.o)" → library + member; plain objects pass through. */
function objectRef(text: string): { object?: string; library?: string } {
  const t = text.trim()
  if (!t) return {}
  const m = t.match(/^(.+?\.(?:l|lib|a|ar))\((.+)\)$/i)
  if (m) return { library: m[1], object: m[2] }
  return { object: t }
}

function rowKind(type: string, attr: string, name: string): { kind: SectionKind; alloc: 'load' | 'nobits' } {
  const byName = classifySectionName(name)
  if (byName === 'stack' || byName === 'heap' || byName === 'vectors' || byName === 'noinit') {
    return { kind: byName, alloc: type === 'Zero' || byName !== 'vectors' ? (type === 'Zero' ? 'nobits' : 'load') : 'load' }
  }
  if (/^RESET$|^\.?isr_?vector|^vectors?$|^\.?intvec/i.test(name)) return { kind: 'vectors', alloc: 'load' }
  if (type === 'Zero') return { kind: /noinit|no_init|uninit/i.test(name) ? 'noinit' : 'bss', alloc: 'nobits' }
  if (type === 'Code' || type === 'Ven' || type.endsWith('Code')) return { kind: 'code', alloc: 'load' }
  if (attr === 'RW') return { kind: 'data', alloc: 'load' }
  return { kind: 'rodata', alloc: 'load' }
}

function regionKindFor(attrs: string, name: string): MemoryRegion['kind'] {
  if (/RAM|RW|ZI|DATA|STACK|HEAP/i.test(name)) return 'ram'
  if (/ROM|FLASH|RO\b|CODE/i.test(name)) return 'flash'
  void attrs
  return undefined
}

function targetFrom(text: string, version?: string): TargetInfo {
  const t: TargetInfo = { arch: 'arm', endian: 'little' }
  const ev: string[] = []
  const attrs = text.match(/BuildAttributes\$\$(\S+)/)
  if (attrs) {
    const a = attrs[1]
    ev.push('BuildAttributes$$ symbol')
    if (/THM_ISAv4/.test(a) && /\$E\$/.test(a)) t.archName = 'Arm Cortex-M4/M7 (Armv7E-M)'
    else if (/THM_ISAv4/.test(a)) t.archName = 'Arm Cortex-M3 (Armv7-M)'
    else if (/THM_ISAv3M/.test(a)) t.archName = 'Arm Cortex-M0/M0+ (Armv6-M)'
    else if (/THM_ISAv5/.test(a)) t.archName = 'Arm Cortex-M33/M23 (Armv8-M)'
    if (/\$EBA8\$/.test(a) && !t.archName) t.archName = 'Arm'
  }
  t.archName ??= 'Arm'
  const startup = text.match(/\b(?:arm_)?startup_([a-z][a-z0-9_]+?)\.o\b/i)
  if (startup) {
    t.device = startup[1].replace(/_+$/, '').toUpperCase()
    ev.push(`startup object ${startup[0]}`)
  }
  const entry = text.match(/Image Entry point\s*:\s*(0x[0-9a-fA-F]+)/)
  if (entry) t.entry = { address: parseHexStr(entry[1]) & ~1 }
  if (ev.length) t.evidence = ev
  void version
  return t
}

export const armlinkParser: MapParser = {
  id: 'armlink',
  name: 'Arm Compiler (armlink)',
  detect: detectArmlink,
  parse(text: string, ctx: ParserContext): ParsedMap {
    const lines = splitLines(text)
    const warn = new WarningSink()
    const loads: LoadRegion[] = []
    const execs: ExecRegion[] = []
    const symbols: MapSymbol[] = []
    const discarded: Contribution[] = []
    const totals: ReportedTotal[] = []
    let grand: number[] | null = null
    let curLoad: LoadRegion | null = null
    let curExec: ExecRegion | null = null
    let block: 'none' | 'symbols-local' | 'symbols-global' | 'map' | 'sizes' | 'removing' = 'none'
    let hasLoadCol = false
    const n = lines.length
    const every = Math.max(1, Math.floor(n / 50))

    const header = text.slice(0, 2000)
    const version =
      header.match(/Arm(?: Compiler)?(?: for Embedded)? (\d+\.\d+(?:\.\d+)?)/i)?.[1] ??
      header.match(/ARM Compiler (\d+\.\d+(?: update \d+)?)/)?.[1] ??
      header.match(/ARM Linker, (\d+\.\d+)/)?.[1]

    for (let i = 0; i < n; i++) {
      if (ctx.progress && i % every === 0) ctx.progress(i / n)
      const l = lines[i]
      if (!l.trim()) continue
      if (/^={10,}/.test(l)) continue

      /* block switches */
      if (/^Image Symbol Table\s*$/.test(l)) {
        block = 'symbols-local'
        continue
      }
      if (/^\s+Local Symbols\s*$/.test(l)) {
        block = 'symbols-local'
        continue
      }
      if (/^\s+Global Symbols\s*$/.test(l)) {
        block = 'symbols-global'
        continue
      }
      if (/^Memory Map of the image\s*$/.test(l)) {
        block = 'map'
        continue
      }
      if (/^Image component sizes\s*$/.test(l)) {
        block = 'sizes'
        continue
      }
      if (/^Removing Unused input sections from the image\.\s*$/.test(l)) {
        block = 'removing'
        continue
      }
      if (/^(Section Cross References|Adding Veneers|Accessing|Mapping Symbols|Removing \d+ unused)/.test(l)) {
        if (block !== 'removing') block = 'none'
      }

      const tot = l.match(RE_TOTAL)
      if (tot) {
        const value = Number(tot[3])
        if (tot[1] === 'RO')
          totals.push({ key: 'armlink.ro', label: 'Total RO size (code + RO data)', value, unit: 'bytes', raw: l.trim(), query: { kinds: ['vectors', 'code', 'rodata', 'config', 'other'] } })
        else if (tot[1] === 'RW')
          totals.push({ key: 'armlink.rw', label: 'Total RW size (RW + ZI data)', value, unit: 'bytes', raw: l.trim(), query: { kinds: ['data', 'bss', 'noinit', 'heap', 'stack'] } })
        else
          totals.push({ key: 'armlink.rom', label: 'Total ROM size (code + RO + RW data)', value, unit: 'bytes', raw: l.trim(), query: { measure: 'image' } })
        continue
      }

      if (block === 'removing') {
        const m = l.match(/^\s+Removing (.+?)\((.+)\), \((\d+) bytes\)\.\s*$/)
        if (m) {
          const size = Number(m[3])
          if (size > 0) discarded.push({ name: m[2], address: 0, size, ...objectRef(m[1]) })
        }
        continue
      }

      if (block === 'symbols-local' || block === 'symbols-global') {
        if (/^\s+Symbol Name\s+Value/.test(l)) continue
        const m = l.match(RE_SYMBOL)
        if (!m) continue
        const [, name, value, , type, size, where] = m
        if (type === 'Number' || type === 'Section') continue
        if (/^BuildAttributes\$\$|^\$[adt](\.|$)|^\.\.?\//.test(name)) continue
        const addr = parseHexStr(value)
        const thumb = type === 'Thumb Code'
        const sym: MapSymbol = {
          name,
          address: thumb ? addr & ~1 : addr,
          binding: block === 'symbols-local' ? 'local' : 'global',
          type: type.endsWith('Code') ? 'func' : 'object',
        }
        const sz = Number(size)
        if (sz > 0) {
          sym.size = sz
          sym.sizeSource = 'map'
        }
        const ow = where.match(/^(.*?)\((.*)\)$/)
        if (ow) Object.assign(sym, objectRef(ow[1]))
        else if (where && !/ABSOLUTE/.test(where)) Object.assign(sym, objectRef(where))
        if (/\$\$(Base|Limit|Length|ZI\$\$Base|ZI\$\$Limit|RO|RW)/.test(name) || /^Image\$\$|^Load\$\$|^Region\$\$/.test(name)) sym.linkerGenerated = true
        symbols.push(sym)
        continue
      }

      if (block === 'map') {
        const lr = l.match(RE_LOAD)
        if (lr) {
          const comp = lr[5].match(/COMPRESSED\[(0x[0-9a-fA-F]+)\]/)
          curLoad = { name: lr[1], base: parseHexStr(lr[2]), size: parseHexStr(lr[3]), max: parseHexStr(lr[4]), compressed: comp ? parseHexStr(comp[1]) : undefined, execs: [] }
          loads.push(curLoad)
          curExec = null
          continue
        }
        const en = l.match(RE_EXEC_NEW)
        const eo = en ? null : l.match(RE_EXEC_OLD)
        if (en || eo) {
          const name = (en ?? eo)![1]
          const base = parseHexStr((en ?? eo)![2])
          const load = en && en[3] !== '-' ? parseHexStr(en[3]) : undefined
          const size = parseHexStr(en ? en[4] : eo![3])
          const max = parseHexStr(en ? en[5] : eo![4])
          const attrs = (en ? en[6] : eo![5]).trim()
          const comp = attrs.match(/COMPRESSED\[(0x[0-9a-fA-F]+)\]/)
          const section: ParsedSection = { name, space: 'mem', address: base, size, contributions: [], attributes: attrs.replace(/^,\s*/, '') || undefined, group: curLoad?.name }
          curExec = { name, base, load, size, max, compressed: comp ? parseHexStr(comp[1]) : undefined, attrs, section, rwImageEnd: base }
          execs.push(curExec)
          curLoad?.execs.push(curExec)
          continue
        }
        const head = l.match(/^\s+(Exec Addr|Base Addr)\s+(Load Addr)?/)
        if (head) {
          hasLoadCol = !!head[2]
          continue
        }
        if (!curExec) continue
        const t = l.trim().split(/\s+/)
        if (!HEX.test(t[0])) continue
        let k = 0
        const exec = parseHexStr(t[k++])
        if (hasLoadCol && (t[k] === '-' || HEX.test(t[k]) || t[k] === 'COMPRESSED')) k++
        const size = parseHexStr(t[k++])
        const type = t[k] === 'Thumb' || t[k] === 'ARM' ? `${t[k++]} ${t[k++]}` : t[k++]
        if (type === 'PAD') {
          curExec.section.contributions.push({ name: '*fill*', address: exec, size, fill: true })
          continue
        }
        const attr = t[k++] ?? ''
        if (/^\d+$/.test(t[k] ?? '')) k++ // Idx
        if (t[k] === '*') k++ // entry point marker
        const secName = t[k++] ?? '?'
        const objText = t.slice(k).join(' ')
        const { kind, alloc } = rowKind(type, attr, secName)
        const c: Contribution = { name: secName, address: exec, size, kind, alloc, attributes: `${type} ${attr}`.trim(), ...objectRef(objText) }
        if (!objText) c.linkerGenerated = true
        curExec.section.contributions.push(c)
        if (alloc === 'load') curExec.rwImageEnd = Math.max(curExec.rwImageEnd, exec + size)
        continue
      }

      if (block === 'sizes') {
        const g = l.match(/^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+Grand Totals\s*$/)
        if (g) grand = g.slice(1).map(Number)
      }
    }

    if (!execs.length) throw new MapParseError('No "Execution Region" tables found in the armlink map (link with --map).')

    /* ── sections: kind / alloc / load image ── */
    const sections: ParsedSection[] = []
    for (const lr of loads.length ? loads : [{ name: '', base: 0, size: 0, max: 0, execs } as LoadRegion]) {
      let cursor = lr.base
      for (const e of lr.execs) {
        const s = e.section
        const inPlace = e.base === lr.base || (e.load !== undefined && e.load === e.base)
        const bytes = new Map<SectionKind, number>()
        for (const c of s.contributions) if (!c.fill && c.kind) bytes.set(c.kind, (bytes.get(c.kind) ?? 0) + c.size)
        let main: SectionKind = 'other'
        let best = -1
        for (const [k, v] of bytes) if (v > best) [main, best] = [k, v]
        s.kind = main
        const allZero = s.contributions.every((c) => c.fill || c.alloc === 'nobits')
        s.alloc = allZero || /\bUNINIT\b|\bEMPTY\b/.test(e.attrs) ? 'nobits' : 'load'
        if (/\bEMPTY\b/.test(e.attrs)) {
          /* ARM_LIB_STACK / ARM_LIB_HEAP regions reserved with EMPTY */
          s.kind = /HEAP/i.test(e.name) ? 'heap' : /STACK/i.test(e.name) ? 'stack' : s.kind === 'other' ? 'bss' : s.kind
        }
        /* the contributions' own kinds make the section heterogeneous; drop those equal to the section kind */
        for (const c of s.contributions) {
          if (c.kind === s.kind) delete c.kind
          if (c.alloc === s.alloc) delete c.alloc
        }
        if (!inPlace && s.alloc === 'load') {
          const image = e.compressed ?? Math.max(0, e.rwImageEnd - e.base)
          const loadAddr = e.load ?? cursor
          if (image > 0) {
            s.loadAddress = loadAddr
            s.loadSize = image
          }
        }
        /* next execution region's image follows this one's in the load region */
        if (e.load !== undefined) cursor = e.load + (inPlace ? e.size : (s.loadSize ?? 0))
        else cursor += inPlace ? e.size : (s.loadSize ?? 0)
        sections.push(s)
      }
    }

    /* ── regions ── */
    const regions: MemoryRegion[] = []
    for (const lr of loads) {
      const known = lr.max !== UNBOUNDED && lr.max > 0
      regions.push({
        name: lr.name,
        space: 'mem',
        origin: lr.base,
        length: known ? lr.max : Math.max(lr.size, 1),
        kind: 'flash',
        synthetic: known ? undefined : true,
        note: known ? 'Load region (Max from the scatter file)' : 'Load region without a stated maximum',
      })
    }
    for (const e of execs) {
      if (loads.some((lr) => e.base >= lr.base && e.base < lr.base + Math.max(lr.max === UNBOUNDED ? lr.size : lr.max, lr.size))) continue
      const known = e.max !== UNBOUNDED && e.max > 0 && e.max < 0xf0000000
      regions.push({
        name: e.name,
        space: 'mem',
        origin: e.base,
        length: known ? e.max : Math.max(e.size, 1),
        kind: regionKindFor(e.attrs, e.name) ?? 'ram',
        synthetic: known ? undefined : true,
        note: known ? 'Execution region (Max from the scatter file)' : 'Execution region without a stated maximum',
      })
    }
    /* execution regions sharing the same address range (e.g. RW_IRAM1 + ARM_LIB_STACK) are fine: findRegion picks the smallest */

    if (grand) {
      const [code, , ro, rw, zi] = grand
      totals.push({ key: 'armlink.code', label: 'Code (Grand Totals)', value: code, unit: 'bytes', tolerance: Math.max(8, code * 0.002), query: { kinds: ['code'] } })
      totals.push({ key: 'armlink.zi', label: 'ZI data (Grand Totals)', value: zi, unit: 'bytes', tolerance: 8, query: { kinds: ['bss', 'noinit', 'heap', 'stack'] } })
      totals.push({ key: 'armlink.rwdata', label: 'RW data (Grand Totals)', value: rw, unit: 'bytes', tolerance: 8, query: { kinds: ['data'] } })
      void ro
    }

    const target = targetFrom(text, version)
    const ac6 = /Arm Compiler for Embedded 6|ARM Compiler 6|armclang/i.test(header)
    return {
      format: {
        id: 'armlink',
        name: ac6 ? 'Arm Compiler 6 (armlink)' : 'Arm Compiler (armlink)',
        vendor: 'Arm',
        version,
        variant: ac6 ? 'ac6' : 'ac5',
        confidence: 0,
      },
      target,
      regions,
      sections,
      symbols,
      discarded,
      reportedTotals: totals,
      warnings: warn.list(),
    }
  },
}

