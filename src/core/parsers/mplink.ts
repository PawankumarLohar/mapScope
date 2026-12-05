/**
 * Microchip MPLINK maps (MPASM / MPLAB C18 / C30-era PIC16 and PIC18 projects).
 *
 *   MPLINK 5.08, LINKER
 *                                    Section Info
 *                     Section       Type    Address   Location Size(Bytes)
 *                   ---------  ---------  ---------  ---------  ---------
 *                    RES_VECT       code   0x000000    program   0x000008
 *                      .cinit    romdata   0x0000a8    program   0x000002
 *                .udata_main.o      udata   0x000060       data   0x000010
 *                                 Program Memory Usage
 *               936 out of 33048 program addresses used, program memory utilization is 2%
 *                                 Symbols - Sorted by Address
 *                        Name    Address   Location    Storage File
 *
 * Sizes are in bytes; on word-addressed PIC16 parts program addresses count
 * 14-bit words, so program sizes are converted to address units (2 bytes per
 * word in the HEX image).
 */
import type { AddressSpace, MapParser, MapSymbol, ParsedMap, ParsedSection, ParserContext, ReportedTotal, SectionKind } from '../model.ts'
import { MapParseError } from '../model.ts'
import { splitLines, WarningSink } from '../util.ts'

export function detectMplink(sample: string): number {
  if (/^MPLINK \d+\.\d+, LINKER/im.test(sample)) return 0.98
  if (/^\s+Section Info\s*$/m.test(sample) && /Section\s+Type\s+Address\s+Location\s+Size\(Bytes\)/.test(sample)) return 0.95
  return 0
}

function kindFor(type: string, name: string): SectionKind {
  const t = type.toLowerCase()
  if (/vect|reset|isr/i.test(name) && t === 'code') return /isr/i.test(name) ? 'code' : 'vectors'
  if (t === 'code') return 'code'
  if (t === 'romdata') return /config|__config/i.test(name) ? 'config' : /eedata|eeprom/i.test(name) ? 'eeprom' : 'rodata'
  if (t.startsWith('idata')) return 'data'
  if (/stack/i.test(name)) return 'stack'
  if (/heap/i.test(name)) return 'heap'
  if (t.startsWith('udata')) return 'bss'
  if (t === 'absolute') return 'other'
  return 'other'
}

export const mplinkParser: MapParser = {
  id: 'mplink',
  name: 'Microchip MPLINK',
  detect: detectMplink,
  parse(text: string, ctx: ParserContext): ParsedMap {
    const lines = splitLines(text)
    const warn = new WarningSink()
    const rows: Array<{ name: string; type: string; addr: number; loc: string; bytes: number }> = []
    const symbols: MapSymbol[] = []
    const totals: ReportedTotal[] = []
    let block: 'none' | 'sections' | 'symbols' = 'none'
    let symbolsDone = false
    const n = lines.length
    for (let i = 0; i < n; i++) {
      if (ctx.progress && i % 2000 === 0) ctx.progress(i / n)
      const l = lines[i]
      if (/^\s+Section Info\s*$/.test(l)) {
        block = 'sections'
        continue
      }
      if (/^\s+Symbols - Sorted by Address\s*$/.test(l)) {
        block = symbolsDone ? 'none' : 'symbols'
        continue
      }
      if (/^\s+(Program Memory Usage|Symbols - Sorted by Name|External Symbols)/.test(l)) {
        block = 'none'
        continue
      }
      const use = l.match(/^\s*(\d+) out of (\d+) program addresses used/)
      if (use) totals.push({ key: 'mplink.program', label: 'Program addresses used (MPLINK)', value: Number(use[1]), unit: 'addresses', tolerance: 16, raw: l.trim(), query: { space: 'program' } })
      if (block === 'sections') {
        const m = l.match(/^\s+(\S+)\s+(\w+)\s+0x([0-9a-fA-F]+)\s+(program|data|eeprom|config)\s+0x([0-9a-fA-F]+)\s*$/)
        if (m) rows.push({ name: m[1], type: m[2], addr: parseInt(m[3], 16), loc: m[4], bytes: parseInt(m[5], 16) })
        continue
      }
      if (block === 'symbols') {
        const m = l.match(/^\s+(\S+)\s+0x([0-9a-fA-F]+)\s+(program|data)\s+(\w+)\s*(.*?)\s*$/)
        if (m) symbols.push({ name: m[1], address: parseInt(m[2], 16), space: m[3], binding: m[4] === 'static' ? 'local' : 'global', object: m[5] || undefined, type: m[3] === 'program' ? 'func' : 'object' })
        else if (/^\s*$/.test(l) && symbols.length) symbolsDone = true
      }
    }
    if (!rows.length) throw new MapParseError('No "Section Info" table found in the MPLINK map.')

    /* word-addressed program memory: consecutive sections are size/2 apart */
    const prog = rows.filter((r) => r.loc === 'program' && r.bytes > 0).sort((a, b) => a.addr - b.addr)
    let words = 0
    let bytes = 0
    for (let k = 1; k < prog.length; k++) {
      const gap = prog[k].addr - prog[k - 1].addr
      if (gap === prog[k - 1].bytes / 2) words++
      else if (gap === prog[k - 1].bytes) bytes++
    }
    const wordAddressed = words > bytes
    const sections: ParsedSection[] = rows
      .filter((r) => r.bytes > 0)
      .map((r) => {
        const kind = kindFor(r.type, r.name)
        const space = r.loc === 'data' ? 'data' : 'program'
        return {
          name: r.name,
          space,
          address: r.addr,
          size: space === 'program' && wordAddressed ? r.bytes / 2 : r.bytes,
          kind,
          alloc: ['bss', 'noinit', 'heap', 'stack'].includes(kind) ? 'nobits' : 'load',
          attributes: r.type,
          contributions: [],
        } satisfies ParsedSection
      })
    const spaces: AddressSpace[] = [
      wordAddressed ? { id: 'program', name: 'Program memory', unit: 'word', bytesPerUnit: 1.75, bitsPerUnit: 14 } : { id: 'program', name: 'Program memory', unit: 'byte', bytesPerUnit: 1 },
      { id: 'data', name: 'Data memory', unit: 'byte', bytesPerUnit: 1 },
    ]
    return {
      format: { id: 'mplink', name: 'Microchip MPLINK', vendor: 'Microchip', version: text.match(/MPLINK (\d+\.\d+)/i)?.[1], confidence: 0 },
      target: { arch: wordAddressed ? 'pic16' : 'pic18', archName: wordAddressed ? 'PIC16' : 'PIC18' },
      spaces,
      regions: [],
      sections,
      symbols,
      reportedTotals: totals,
      warnings: warn.list(),
    }
  },
}
