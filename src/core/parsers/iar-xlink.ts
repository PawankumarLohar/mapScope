/**
 * IAR XLINK maps ("IAR Universal Linker": 8051, MSP430, AVR, HCS12, STM8, …).
 *
 *                  *      SEGMENTS IN ADDRESS ORDER       *
 *   SEGMENT              SPACE    START ADDRESS   END ADDRESS     SIZE  TYPE  ALIGN
 *   =======              =====    =============   ===========     ====  ====  =====
 *   INTVEC               CODE          00000000 - 00000085          86   com    0
 *   XDATA_Z              XDATA         00000100 - 0000012F          30   rel    0
 *
 *     8 875 bytes of CODE  memory (+ 24 range fill )
 *
 * Segments become sections in the address space named by SPACE; the IAR
 * segment suffixes give the kind (_Z zero-initialized, _I initialized,
 * _ID initializers, _N no-init, _C constants). The closing "bytes of X
 * memory" lines are cross-checked per space.
 */
import { classifySectionName } from '../classify.ts'
import type { AddressSpace, MapParser, ParsedMap, ParsedSection, ParserContext, ReportedTotal, SectionKind, TargetInfo } from '../model.ts'
import { MapParseError } from '../model.ts'
import { splitLines, WarningSink } from '../util.ts'

export function detectIarXlink(sample: string): number {
  if (/IAR Universal Linker V\d/.test(sample)) return 0.98
  if (/SEGMENTS IN ADDRESS ORDER/.test(sample) && /SEGMENT\s+SPACE\s+START ADDRESS\s+END ADDRESS/.test(sample)) return 0.95
  return 0
}

function kindFor(name: string, space: string): SectionKind {
  const n = name.toUpperCase()
  if (/^(INTVEC|RESET|VECT|INTERRUPT_VECTOR|\w*_VECT)/.test(n)) return 'vectors'
  if (/STACK|^CSTACK|^RSTACK|^ISTACK|^XSTACK|^PSTACK|^EXT_STACK/.test(n)) return 'stack'
  if (/HEAP/.test(n)) return 'heap'
  if (/_ID$/.test(n)) return 'rodata' // initializer copies
  if (/_Z$|_ZI$/.test(n)) return 'bss'
  if (/_I$/.test(n)) return 'data'
  if (/_N$|_AN$|NOINIT/.test(n)) return 'noinit'
  if (/_C$|_AC$|CONST|CSTR|_K$/.test(n)) return 'rodata'
  if (/CODE|CSTART|RCODE|ISR|TEXT|DIFUNCT|INIT/.test(n)) return 'code'
  const byName = classifySectionName(name)
  if (byName !== 'other') return byName
  return /CODE|CONST/.test(space) ? 'rodata' : 'bss'
}

export const iarXlinkParser: MapParser = {
  id: 'iar-xlink',
  name: 'IAR XLINK',
  detect: detectIarXlink,
  parse(text: string, ctx: ParserContext): ParsedMap {
    const lines = splitLines(text)
    const warn = new WarningSink()
    const sections: ParsedSection[] = []
    const totals: ReportedTotal[] = []
    const spaceNames = new Set<string>()
    let inTable = false
    let pending: string | null = null
    const n = lines.length
    for (let i = 0; i < n; i++) {
      if (ctx.progress && i % 2000 === 0) ctx.progress(i / n)
      const l = lines[i]
      if (/SEGMENTS IN ADDRESS ORDER/.test(l)) {
        inTable = true
        continue
      }
      if (inTable && /\*\s+(END OF CROSS REFERENCE|MODULE SUMMARY|SEGMENTS IN DUMP ORDER)/.test(l)) inTable = false
      const tot = l.match(/^\s*([\d ]+?) bytes of (\w+)\s+memory/)
      if (tot) {
        const sp = tot[2]
        totals.push({ key: `xlink.${sp}`, label: `${sp} memory (XLINK summary)`, value: Number(tot[1].replace(/\s/g, '')), unit: 'bytes', tolerance: 16, raw: l.trim(), query: { space: sp, excludeSections: [] } })
        continue
      }
      if (!inTable) continue
      /* packed segment groups are printed as "<BANKED_CODE,CODE_C> 1" */
      let m = l.match(/^(<[^>]+>(?:\s+\d+)?|\S+)\s+(\w+)\s+([0-9A-Fa-f]+)\s+-\s+([0-9A-Fa-f]+)\s+([0-9A-Fa-f]+)\s+(rel|com|dse|stc|abs|sep|ovr)\b/)
      if (!m && pending) {
        const c = l.match(/^\s+(\w+)\s+([0-9A-Fa-f]+)\s+-\s+([0-9A-Fa-f]+)\s+([0-9A-Fa-f]+)\s+(rel|com|dse|stc|abs|sep|ovr)\b/)
        if (c) m = ['', pending, c[1], c[2], c[3], c[4], c[5]] as unknown as RegExpMatchArray
      }
      pending = null
      if (!m) {
        const only = l.match(/^(<[^>]+>(?:\s+\d+)?|[A-Z_?][\w?]*)\s*$/)
        if (only) pending = only[1]
        continue
      }
      const [, rawName, space, start, , size, type] = m
      const g = rawName.match(/^<([^>]+)>(?:\s+(\d+))?$/)
      const name = g ? `${g[1]}${g[2] ? ` (${g[2]})` : ''}` : rawName
      const bytes = parseInt(size, 16)
      if (type === 'dse' || bytes <= 0) continue
      spaceNames.add(space)
      const kind = kindFor(name, space)
      sections.push({
        name,
        space,
        address: parseInt(start, 16),
        size: bytes,
        kind,
        alloc: ['bss', 'noinit', 'heap', 'stack'].includes(kind) ? 'nobits' : 'load',
        attributes: `${space} ${type}`,
        contributions: [],
      })
    }
    if (!sections.length) throw new MapParseError('No "SEGMENTS IN ADDRESS ORDER" table found in the XLINK map.')

    const spaces: AddressSpace[] = [...spaceNames].map((id) => ({ id, name: `${id[0]}${id.slice(1).toLowerCase()} memory`, unit: id === 'BIT' ? 'bit' : 'byte', bytesPerUnit: id === 'BIT' ? 0.125 : 1 }))
    for (const t of totals) if (t.query?.space && !spaceNames.has(t.query.space)) delete t.query
    const cpu = text.match(/Target CPU\s*=\s*(\w+)/)?.[1] ?? ''
    const target: TargetInfo = /x51|8051/i.test(cpu)
      ? { arch: '8051', archName: 'Intel 8051 (MCS-51)' }
      : /msp430|430/i.test(cpu)
        ? { arch: 'msp430', archName: 'MSP430' }
        : /avr|a90/i.test(cpu)
          ? { arch: 'avr', archName: 'AVR' }
          : cpu
            ? { archName: cpu }
            : {}
    const dev = text.match(/\b(CC25\d\d|CC24\d\d|CC11\d\d|MSP430\w+|ATmega\w+|STM8\w+)\b/i)
    if (dev) target.device = dev[1].toUpperCase()
    return {
      format: { id: 'iar-xlink', name: 'IAR XLINK', vendor: 'IAR Systems', version: text.match(/IAR Universal Linker V([\d.]+)/)?.[1], confidence: 0 },
      target,
      spaces,
      regions: [],
      sections,
      symbols: [],
      reportedTotals: totals.filter((t) => t.query),
      warnings: warn.list(),
    }
  },
}
