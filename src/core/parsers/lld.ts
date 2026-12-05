/**
 * LLVM lld map parser (`-Wl,-Map=x.map` with ld.lld, rust-lld, Zephyr, …).
 *
 *        VMA      LMA     Size Align Out     In      Symbol
 *    8000000  8000000      520     4 .text
 *    8000000  8000000      12c     4         main.o:(.text)
 *    8000001  8000001       10     1                 main
 *          0        0        0     1 _Min_Heap_Size = 0x2000
 *   20002a90 20002a90     2000     1         . = . + _Min_Heap_Size
 *
 * Fixed columns: the Out text starts at the column of "Out" in the header;
 * input sections are indented by 8 more, symbols by 16. Numbers are hex
 * without prefix. Older lld prints "Address Size Align Out In Symbol".
 * Symbol rows carry st_size. lld prints no memory regions; they are
 * synthesized from addresses by finalize().
 */
import { classifySection, classifySectionName } from '../classify.ts'
import type { Contribution, MapParser, MapSymbol, ParsedMap, ParsedSection, ParserContext, SectionKind, TargetInfo } from '../model.ts'
import { MapParseError } from '../model.ts'
import { splitLines, splitObjectRef, WarningSink } from '../util.ts'

const HEADER = /^\s*(VMA\s+LMA|Address|VMA)\s+Size\s+Align\s+Out\s+In\s+Symbol\s*$/m

export function detectLld(sample: string): number {
  const m = sample.match(HEADER)
  if (!m) return 0
  return m[1].startsWith('VMA') ? 0.98 : 0.9
}

const MAPPING_SYMBOL = /^\$[atdx](\.|$)/
const ASSIGN = /^(PROVIDE(?:_HIDDEN)?\s*\(\s*)?([A-Za-z_.$][\w.$@]*)\s*(=|\+=|-=)\s*/

function inputSectionName(text: string): { name: string; ref: string } {
  /* "path/to/a.o:(.text.main)", "lib.a(x.o):(.data)", "<internal>:(.ARM.exidx)" */
  const i = text.lastIndexOf(':(')
  if (i > 0 && text.endsWith(')')) return { name: text.slice(i + 2, -1), ref: text.slice(0, i) }
  return { name: text, ref: '' }
}

function targetFromText(text: string, thumb: boolean): TargetInfo {
  const t: TargetInfo = {}
  const ev: string[] = []
  const rust = text.match(/\b(thumbv\w+|riscv\d+\w*|armv\w+|aarch64|xtensa\w*)-[\w]+-none-\w+/)
  if (rust) {
    const triple = rust[1]
    ev.push(`Rust target triple ${rust[0]}`)
    if (triple.startsWith('thumbv6m')) Object.assign(t, { arch: 'arm', archName: 'Arm Cortex-M0/M0+' })
    else if (triple.startsWith('thumbv7em')) Object.assign(t, { arch: 'arm', archName: triple.endsWith('hf') ? 'Arm Cortex-M4F/M7' : 'Arm Cortex-M4/M7' })
    else if (triple.startsWith('thumbv7m')) Object.assign(t, { arch: 'arm', archName: 'Arm Cortex-M3' })
    else if (triple.startsWith('thumbv8m.main')) Object.assign(t, { arch: 'arm', archName: 'Arm Cortex-M33' })
    else if (triple.startsWith('thumbv8m.base')) Object.assign(t, { arch: 'arm', archName: 'Arm Cortex-M23' })
    else if (triple.startsWith('riscv')) Object.assign(t, { arch: 'riscv', archName: 'RISC-V' })
    else if (triple.startsWith('xtensa')) Object.assign(t, { arch: 'xtensa', archName: 'Xtensa' })
  }
  if (!t.arch && thumb) {
    Object.assign(t, { arch: 'arm', archName: /\b0?8[0-9a-f]{6}\b/.test(text.slice(0, 20000)) ? 'Arm Cortex-M' : 'Arm (Thumb)' })
    ev.push('Thumb mapping symbols ($t)')
  }
  if (!t.arch && /\.MIPS\.abiflags|\.reginfo|\b_gp\b/.test(text)) Object.assign(t, { arch: 'mips', archName: 'MIPS' })
  if (!t.arch && /\.riscv\.attributes|__global_pointer\$/.test(text)) Object.assign(t, { arch: 'riscv', archName: 'RISC-V' })
  const startup = text.match(/startup_([a-z][a-z0-9_]+?)\.(?:s|S|c|o|obj)\b/i)
  if (startup) {
    t.device = startup[1].replace(/_+$/, '').toUpperCase()
    ev.push(`startup file ${startup[0]}`)
  }
  if (ev.length) t.evidence = ev
  t.endian = 'little'
  return t
}

export const lldParser: MapParser = {
  id: 'lld',
  name: 'LLVM lld',
  detect: detectLld,
  parse(text: string, ctx: ParserContext): ParsedMap {
    const lines = splitLines(text)
    const warn = new WarningSink()
    let h = 0
    while (h < lines.length && !HEADER.test(lines[h])) h++
    if (h >= lines.length) throw new MapParseError('No lld map header ("VMA LMA Size Align Out In Symbol") found.')
    const header = lines[h]
    const outCol = header.indexOf('Out')
    const hasLma = /VMA\s+LMA/.test(header)
    const numCount = hasLma ? 4 : 3

    const sections: ParsedSection[] = []
    const symbols: MapSymbol[] = []
    let sec: ParsedSection | null = null
    let chunk: Contribution | null = null
    let thumb = false
    let lastAssign = ''
    const n = lines.length
    const every = Math.max(1, Math.floor(n / 50))

    for (let i = h + 1; i < n; i++) {
      if (ctx.progress && i % every === 0) ctx.progress(i / n)
      const line = lines[i]
      if (!line.trim()) continue
      if (/^Cross Reference Table\s*$/.test(line)) break
      if (line.length <= outCol) continue
      const nums = line.slice(0, outCol).trim().split(/\s+/)
      if (nums.length !== numCount || !nums.every((x) => /^[0-9a-fA-F]+$/.test(x))) {
        warn.add(`Unrecognized line ${i + 1}`)
        continue
      }
      const vma = parseInt(nums[0], 16)
      const lma = hasLma ? parseInt(nums[1], 16) : vma
      const size = parseInt(nums[hasLma ? 2 : 1], 16)
      const rest = line.slice(outCol)
      const indent = rest.length - rest.trimStart().length
      const body = rest.trim()
      const depth = indent >= 16 ? 2 : indent >= 8 ? 1 : 0

      const assign = body.match(ASSIGN)
      if (depth < 2 && (assign || /^\.\s*(=|\+=)/.test(body))) {
        lastAssign = body
        if (assign && assign[2] !== '.') symbols.push({ name: assign[2], address: vma, linkerGenerated: true, binding: 'global', type: sec ? undefined : 'abs' })
        /* ". = . + _Min_Heap_Size" reserves space inside the current section */
        if (depth === 1 && sec && size > 0 && /^\.\s*(=\s*\.\s*\+|\+=)/.test(body)) {
          const kind: SectionKind | undefined = /heap/i.test(body) ? 'heap' : /stack/i.test(body) ? 'stack' : undefined
          sec.contributions.push({
            name: kind ? `${kind} reservation` : body,
            address: vma,
            size,
            linkerGenerated: true,
            ...(kind ? { kind } : { fill: true }),
          })
          chunk = null
        }
        continue
      }

      if (depth === 0) {
        const s: ParsedSection = { name: body, space: 'mem', address: vma, size, contributions: [] }
        if (hasLma && lma !== vma) s.loadAddress = lma
        sections.push(s)
        sec = s
        chunk = null
        lastAssign = ''
        continue
      }

      if (depth === 1) {
        if (!sec) continue
        /* data commands: LONG(x), BYTE(x) … ; fills: "<internal>:(.text)" etc. */
        if (/^(BYTE|SHORT|LONG|QUAD|SQUAD|FILL)\s*\(/.test(body)) {
          if (size > 0) sec.contributions.push({ name: body, address: vma, size, linkerGenerated: true })
          chunk = null
          continue
        }
        const { name, ref } = inputSectionName(body)
        const c: Contribution = { name, address: vma, size }
        if (ref && ref !== '<internal>') Object.assign(c, splitObjectRef(ref))
        else c.linkerGenerated = true
        sec.contributions.push(c)
        chunk = c
        lastAssign = ''
        continue
      }

      /* depth 2: symbol */
      if (MAPPING_SYMBOL.test(body)) {
        if (body.startsWith('$t')) thumb = true
        continue
      }
      const sym: MapSymbol = { name: body, address: vma, binding: 'global' }
      if (size > 0) {
        sym.size = size
        sym.sizeSource = 'map'
      }
      if (sec) {
        sym.section = sections.length - 1
        if (chunk) sym.contribution = sec.contributions.length - 1
      }
      symbols.push(sym)
    }
    void lastAssign

    if (!sections.length) throw new MapParseError('The lld map lists no output sections.')

    /* classification */
    for (const s of sections) {
      let kind = classifySection(s.name)
      const isDebugLike = s.address === 0 && (s.loadAddress === undefined || s.loadAddress === 0) && kind === 'other'
      if (isDebugLike && !s.contributions.some((c) => c.object && /\.(text|data|rodata|bss)/.test(c.name))) kind = 'debug'
      const reservations = new Set(s.contributions.filter((c) => c.kind === 'heap' || c.kind === 'stack').map((c) => c.kind))
      if (reservations.size && (kind === 'other' || kind === 'heap' || kind === 'stack')) kind = reservations.has('stack') ? 'stack' : 'heap'
      s.kind = kind
      s.alloc = kind === 'debug' ? 'noalloc' : kind === 'bss' || kind === 'noinit' || kind === 'heap' || kind === 'stack' ? 'nobits' : 'load'
      if (reservations.size) s.alloc = 'nobits'
      if (s.alloc !== 'load') delete s.loadAddress
      if (s.alloc !== 'noalloc') {
        for (const c of s.contributions) {
          if (c.kind || c.fill) continue
          const ck = classifySectionName(c.name)
          if (ck !== 'other' && ck !== 'debug' && ck !== kind) c.kind = ck
        }
        if (s.kind === 'other') {
          const kinds = new Set(s.contributions.filter((c) => c.size > 0 && !c.fill).map((c) => c.kind ?? 'other'))
          if (kinds.size === 1 && !kinds.has('other')) {
            s.kind = [...kinds][0]
            for (const c of s.contributions) if (c.kind === s.kind) delete c.kind
            if (s.kind === 'bss' || s.kind === 'noinit' || s.kind === 'heap' || s.kind === 'stack') {
              s.alloc = 'nobits'
              delete s.loadAddress
            }
          }
        }
      }
    }
    /* Thumb function symbols carry bit 0 set */
    if (thumb) {
      for (const y of symbols) {
        if (y.linkerGenerated || (y.address & 1) === 0 || y.section === undefined) continue
        const k = sections[y.section].kind
        if (k === 'code' || k === 'vectors') {
          y.address -= 1
          y.type = 'func'
        }
      }
    }

    const target = targetFromText(text, thumb)
    const version = text.match(/LLD (\d+\.\d+(?:\.\d+)?)/)?.[1]
    const rustLld = /rust-lld|[\\/]target[\\/][\w-]+-none-\w+[\\/]/.test(text)
    return {
      format: { id: 'lld', name: rustLld ? 'LLVM lld (rust-lld)' : 'LLVM lld', vendor: 'LLVM', version, variant: rustLld ? 'rust' : undefined, confidence: 0 },
      target,
      regions: [],
      sections,
      symbols,
      warnings: warn.list(),
    }
  },
}
