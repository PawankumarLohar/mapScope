/**
 * Microchip XC16 / XC32 specifics on top of the GNU ld map format.
 *
 * XC32 (PIC32, MIPS): output sections are indented by one space and input
 * sections by two; a "Microchip PIC32 Memory-Usage Report" prints per-region
 * totals ("Total kseg0_program_mem used : 0x9d18 40216 7.7% of 0x80000").
 *
 * XC16 (PIC24/dsPIC): a Harvard machine. Program memory is addressed in PC
 * units (2 per 24-bit instruction word, i.e. 1.5 bytes per unit); data memory
 * in bytes, and both use overlapping numbers. The "Program Memory [Origin …]"
 * and "Data Memory [Origin …]" usage tables say which space each allocated
 * section lives in and give the toolchain totals.
 *
 * Both list best-fit-allocated sections after the debug sections, so the
 * GNU "everything after OUTPUT() is metadata" rule must not be applied.
 */
import type { AddressSpace, ParsedSection, ReportedTotal } from '../model.ts'
import { parseHex } from '../util.ts'

export type MicrochipVariant = 'xc16' | 'xc32'

export function detectMicrochipVariant(head: string): MicrochipVariant | undefined {
  if (/Microchip PIC32 Memory-Usage Report|[\\/]xc32[\\/]|[\\/]pic32m[xzk][\\/]|kseg0_program_mem/i.test(head)) return 'xc32'
  if (/^(Program|Data) Memory\s+\[Origin = /m.test(head) || /[\\/]xc16[\\/]|libpic30|elf32-pic30|coff-pic30|pic30-(elf|coff)/i.test(head)) return 'xc16'
  return undefined
}

/** XC32 indents output sections by one column; detect it from the first memory-map lines. */
export function needsOneColumnShift(lines: string[], from: number): boolean {
  let col0 = 0
  let col1Out = 0
  let col2In = 0
  const end = Math.min(lines.length, from + 6000)
  for (let i = from; i < end; i++) {
    const l = lines[i]
    if (/^\.[\w.$]+\s+0x[0-9a-fA-F]+\s+0x[0-9a-fA-F]+\s*$/.test(l)) col0++
    else if (/^ \.[\w.$]+\s+0x[0-9a-fA-F]+\s+0x[0-9a-fA-F]+\s*$/.test(l)) col1Out++
    else if (/^ {2}\.[\w.$]+\s+0x[0-9a-fA-F]+\s+0x[0-9a-fA-F]+\s+\S/.test(l)) col2In++
  }
  return col0 === 0 && col1Out > 0 && col2In > 0
}

/** "Total kseg0_program_mem used : 0x9d18 40216 7.7% of 0x80000" → per-region reported totals. */
export function xc32ReportedTotals(lines: string[], regionNames: Set<string>): ReportedTotal[] {
  const out: ReportedTotal[] = []
  for (const l of lines) {
    const m = l.match(/^\s*Total (\S+) used\s*:\s*(0x[0-9a-fA-F]+|\d+)\s+(\d+)/)
    if (!m || !regionNames.has(m[1])) continue
    out.push({
      key: `xc32.${m[1]}`,
      label: `${m[1]} used (XC32 usage report)`,
      value: Number(m[3]),
      unit: 'bytes',
      raw: l.trim(),
      /* the report leaves out the run-time stack and the debugger's exception area */
      query: { region: m[1], excludeSections: ['.stack', '._debug_exception'] },
    })
  }
  return out
}

interface Xc16Report {
  program: Map<string, number>
  data: Map<string, number>
  programUnits: number
  dataBytes: number | null
  programBytes: number | null
  programRegionOrigin: number | null
  dataRegionOrigin: number | null
}

/** Parse the XC16 memory-usage tables. Keys are "name@address". */
export function parseXc16Report(lines: string[]): Xc16Report | null {
  const rep: Xc16Report = {
    program: new Map(),
    data: new Map(),
    programUnits: 0,
    dataBytes: null,
    programBytes: null,
    programRegionOrigin: null,
    dataRegionOrigin: null,
  }
  let mode: 'program' | 'data' | 'ivt' | null = null
  let found = false
  for (const l of lines) {
    const head = l.match(/^(Program|Data|Ivt|Auxiliary|Aivt) Memory\s+\[Origin = (0x[0-9a-fA-F]+)/)
    if (head) {
      found = true
      mode = head[1] === 'Data' ? 'data' : head[1] === 'Program' ? 'program' : 'ivt'
      if (head[1] === 'Program') rep.programRegionOrigin = parseHex(head[2])
      if (head[1] === 'Data') rep.dataRegionOrigin = parseHex(head[2])
      continue
    }
    if (!mode) continue
    const total = l.match(/^\s*Total (program|data) memory used \(bytes\):\s*(0x[0-9a-fA-F]+)/)
    if (total) {
      if (total[1] === 'program') rep.programBytes = parseHex(total[2])
      else rep.dataBytes = parseHex(total[2])
      mode = null
      continue
    }
    if (/^(Dynamic Memory Usage|External Symbols)/.test(l)) {
      mode = null
      continue
    }
    const row = l.match(/^(\S+)\s+(0x[0-9a-fA-F]+)\s+(0x[0-9a-fA-F]+|\d+)\s+(0x[0-9a-fA-F]+)/)
    if (!row) continue
    const key = `${row[1]}@${parseHex(row[2])}`
    if (mode === 'data') rep.data.set(key, parseHex(row[4]))
    else {
      const units = parseHex(row[3])
      rep.program.set(key, units)
      if (mode === 'program') rep.programUnits += units
    }
  }
  return found ? rep : null
}

export const XC16_SPACES: AddressSpace[] = [
  { id: 'program', name: 'Program memory', unit: 'PC unit', bytesPerUnit: 1.5 },
  { id: 'data', name: 'Data memory', unit: 'byte', bytesPerUnit: 1 },
]

const DATA_NAME = /^\.?(n|x|y|e|p)?(bss|data)\b|^\.(heap|stack|ndata|nbss|xbss|ybss|pbss|xdata|ydata|eedata|persist|sbss|sdata)/

/**
 * Put every XC16 section into the program or data space. PSV/EDS constants
 * (run address in the data-space window, stored in program memory) are moved
 * to their program-memory address.
 */
export function assignXc16Spaces(sections: ParsedSection[], report: Xc16Report | null): void {
  for (const s of sections) {
    const key = `${s.name}@${s.address}`
    const loadKey = s.loadAddress !== undefined ? `${s.name}@${s.loadAddress}` : null
    if (report?.data.has(key)) {
      s.space = 'data'
      continue
    }
    if (report?.program.has(key)) {
      s.space = 'program'
      continue
    }
    if (loadKey && report?.program.has(loadKey)) {
      /* PSV window: listed by run address in data space, stored in program memory */
      s.space = 'program'
      s.address = s.loadAddress!
      delete s.loadAddress
      continue
    }
    if (s.kind === 'debug' || s.alloc === 'noalloc') {
      s.space = 'program'
      continue
    }
    s.space = DATA_NAME.test(s.name) || s.kind === 'bss' || s.kind === 'data' || s.kind === 'heap' || s.kind === 'stack' || s.kind === 'noinit' ? 'data' : 'program'
  }
}

export function xc16ReportedTotals(report: Xc16Report | null, regionNames: Set<string>): ReportedTotal[] {
  if (!report) return []
  const out: ReportedTotal[] = []
  if (report.programUnits > 0 && regionNames.has('program')) {
    out.push({
      key: 'xc16.program',
      label: 'Program memory used (XC16 usage report)',
      value: report.programUnits,
      unit: 'PC units',
      space: 'program',
      raw: report.programBytes !== null ? `${report.programBytes} bytes` : undefined,
      query: { region: 'program' },
    })
  }
  if (report.dataBytes !== null && regionNames.has('data')) {
    out.push({
      key: 'xc16.data',
      label: 'Data memory used (XC16 usage report)',
      value: report.dataBytes,
      unit: 'bytes',
      space: 'data',
      query: { region: 'data' },
    })
  }
  return out
}
