/**
 * GNU ld / binutils link-map parser (`-Wl,-Map=x.map`).
 * Covers arm-none-eabi, avr, riscv, xtensa (ESP-IDF), msp430-elf, Microchip
 * XC16/XC32 (GNU-derived) and hosted targets.
 *
 * Structure handled:
 *   Archive member included to satisfy reference by file (symbol)  → inclusions
 *   Allocating common symbols                                      → COMMON symbol sizes
 *   Discarded input sections                                       → discarded
 *   Memory Configuration                                           → regions
 *   Linker script and memory map                                   → sections / contributions / symbols
 *   OUTPUT(<file> <bfd-format>)                                    → target; later sections are non-allocated
 *   Cross Reference Table                                          → stop
 *
 * Classification: section names first (classify.ts); then the structural rules
 * pioneered by reference/GCCMapAnalyzer (sections emitted after OUTPUT() are
 * not allocated; sections that claim an already-used load address hold no
 * image bytes) refine sections the names cannot settle.
 */
import { classifySection, classifySectionName } from '../classify.ts'
import type {
  Contribution,
  InclusionReason,
  MapParser,
  MapSymbol,
  MemoryRegion,
  ParsedMap,
  ParsedSection,
  ParserContext,
  SectionKind,
  TargetInfo,
} from '../model.ts'
import { MapParseError } from '../model.ts'
import { parseHex, splitLines, splitObjectRef, WarningSink } from '../util.ts'
import {
  assignXc16Spaces,
  detectMicrochipVariant,
  needsOneColumnShift,
  parseXc16Report,
  xc16ReportedTotals,
  xc32ReportedTotals,
  XC16_SPACES,
} from './microchip.ts'
import { applyAvrDevice } from './avr.ts'

const HEX = '0x[0-9a-fA-F]+'
const RE_SECTION_FULL = new RegExp(`^(\\S+)\\s+(${HEX})\\s+(${HEX})(.*)$`)
const RE_ADDR_SIZE_REST = new RegExp(`^\\s+(${HEX})\\s+(${HEX})(.*)$`)
const RE_INPUT_FULL = new RegExp(`^ (\\S+)\\s+(${HEX})\\s+(${HEX})\\s*(.*)$`)
const RE_ADDR_LINE = new RegExp(`^\\s{2,}(${HEX})\\s+(.*)$`)
const RE_LOAD_ADDR = new RegExp(`load address (${HEX})`)
const RE_REGION = new RegExp(`^(\\S+)\\s+(${HEX})\\s+(${HEX})\\s*(.*?)\\s*$`)

export function detectGnuLd(sample: string): number {
  if (/^\s*VMA\s+LMA\s+Size\s+Align\s+Out\s+In\s+Symbol/m.test(sample)) return 0 // LLVM lld
  if (/^Linker script and memory map\s*$/m.test(sample)) return 0.97
  if (/^Memory Configuration\s*$/m.test(sample) && /^Name\s+Origin\s+Length/m.test(sample)) return 0.95
  /* these preamble headings are printed only by GNU ld (and gold); long preambles can push the memory map past the detection window */
  if (/^Archive member included (to satisfy reference by file|because of file) \(symbol\)/m.test(sample)) return 0.93
  if (/^(Allocating common symbols|Discarded input sections)\s*$/m.test(sample)) return 0.9
  if (/^OUTPUT\(.+\s+\S*(elf|coff|ihex|srec|binary)\S*\)\s*$/m.test(sample)) return 0.6
  return 0
}

/** bfd output format → architecture. */
function archFromFormat(fmt: string): { arch?: string; archName?: string; endian?: 'little' | 'big'; bits?: number } {
  const f = fmt.toLowerCase()
  const endian = /big|-be\b|bigarm|tradbigmips|powerpc(?!le)|m68k|sh(?!l)/.test(f) ? 'big' : 'little'
  const bits = f.startsWith('elf64') || f.includes('x86-64') ? 64 : 32
  const table: Array<[RegExp, string, string]> = [
    [/aarch64/, 'aarch64', 'Arm AArch64'],
    [/arm/, 'arm', 'Arm'],
    [/avr/, 'avr', 'AVR'],
    [/riscv/, 'riscv', 'RISC-V'],
    [/xtensa/, 'xtensa', 'Xtensa'],
    [/msp430/, 'msp430', 'MSP430'],
    [/pic30/, 'pic24', 'PIC24 / dsPIC'],
    [/mips/, 'mips', 'MIPS'],
    [/x86-64/, 'x86_64', 'x86-64'],
    [/i386/, 'x86', 'x86'],
    [/powerpc/, 'ppc', 'PowerPC'],
    [/rx/, 'rx', 'Renesas RX'],
    [/rl78/, 'rl78', 'Renesas RL78'],
    [/v850/, 'v850', 'Renesas V850'],
    [/sh/, 'sh', 'SuperH'],
    [/m68k/, 'm68k', 'Motorola 68k'],
    [/tricore/, 'tricore', 'Infineon TriCore'],
    [/or1k/, 'or1k', 'OpenRISC'],
    [/nios2/, 'nios2', 'Nios II'],
    [/arc/, 'arc', 'ARC'],
    [/sparc/, 'sparc', 'SPARC'],
  ]
  for (const [re, arch, archName] of table) if (re.test(f)) return { arch, archName, endian, bits }
  return { endian, bits }
}

/** Refine the CPU from multilib paths (thumb/v7e-m+dp/hard …), startup files and well-known path fragments. */
function refineTarget(target: TargetInfo, text: string): void {
  const ev: string[] = target.evidence ?? []
  const multilib = text.match(/thumb\/(v\d[\w.+-]*?)(?:\/|\\)/)
  if (multilib && (target.arch === 'arm' || !target.arch)) {
    const v = multilib[1]
    const name = /^v6-m/.test(v)
      ? 'Arm Cortex-M0/M0+'
      : /^v7e-m\+dp/.test(v)
        ? 'Arm Cortex-M7'
        : /^v7e-m/.test(v)
          ? 'Arm Cortex-M4'
          : /^v7-m/.test(v)
            ? 'Arm Cortex-M3'
            : /^v8-m\.base/.test(v)
              ? 'Arm Cortex-M23'
              : /^v8\.1-m/.test(v)
                ? 'Arm Cortex-M55/M85'
                : /^v8-m\.main/.test(v)
                  ? 'Arm Cortex-M33'
                  : /^v7-?(a|r|ar)/.test(v)
                    ? 'Arm Cortex-A/R'
                    : undefined
    if (name) {
      target.arch = 'arm'
      target.archName = name
      ev.push(`multilib directory thumb/${v}`)
    }
  }
  const startup = text.match(/startup_([a-z][a-z0-9_]+?)\.(?:s|S|c)\b/i) ?? text.match(/gcc_startup_([a-z][a-z0-9_]+)\.(?:s|S)\b/i)
  if (startup && !target.device) {
    target.device = startup[1].replace(/_+$/, '').toUpperCase()
    ev.push(`startup file ${startup[0]}`)
  }
  if (!target.device) {
    const avr = text.match(/[\\/]crt(atmega\w+|attiny\w+|atxmega\w+|avr\w+)\.o\b/i) ?? text.match(/[\\/]crt(m\d+\w*|tn\d+\w*|x\d+\w*)\.o\b/i)
    if (avr) {
      target.device = avr[1].toUpperCase()
      ev.push(`AVR start-up object crt${avr[1]}.o`)
    }
  }
  if (!target.device) {
    const esp = text.match(/\b(esp32(?:s2|s3|c2|c3|c5|c6|c61|h2|p4)?|esp8266)\b/i)
    if (esp) {
      target.device = esp[1].toUpperCase()
      if (!target.archName) target.archName = /esp32(s2|s3)?$|esp8266/i.test(esp[1]) ? 'Xtensa' : 'RISC-V'
      ev.push(`path mentions ${esp[1]}`)
    }
  }
  if (ev.length) target.evidence = ev
}

interface Pending {
  type: 'out' | 'in'
  name: string
}

export const gnuLdParser: MapParser = {
  id: 'gnu-ld',
  name: 'GNU ld',
  detect: detectGnuLd,

  parse(text: string, ctx: ParserContext): ParsedMap {
    const lines = splitLines(text)
    const warn = new WarningSink()
    const regions: MemoryRegion[] = []
    const sections: Array<ParsedSection & { _postOutput: boolean; _order: number }> = []
    const symbols: MapSymbol[] = []
    const discarded: Contribution[] = []
    const inclusions: InclusionReason[] = []
    const commonSizes = new Map<string, number>()
    const target: TargetInfo = {}
    let variant: string | undefined
    let version: string | undefined
    const mchp = detectMicrochipVariant(text.slice(0, 400_000))

    let i = 0
    const n = lines.length
    const progressEvery = Math.max(1, Math.floor(n / 50))

    /* ── preamble blocks (before the memory map) ── */
    let mapStart = -1
    let memStart = -1
    for (let k = 0; k < n; k++) {
      const l = lines[k]
      if (memStart < 0 && /^Memory Configuration\s*$/.test(l)) memStart = k
      if (/^Linker script and memory map\s*$/.test(l)) {
        mapStart = k
        break
      }
    }
    if (mapStart < 0 && memStart < 0) throw new MapParseError('No "Linker script and memory map" or "Memory Configuration" block found.')

    const preambleEnd = memStart >= 0 ? memStart : mapStart
    for (i = 0; i < preambleEnd; i++) {
      const l = lines[i]
      if (/^Archive member included (to satisfy reference by file|because of file) \(symbol\)/.test(l)) {
        i++
        let member: string | null = null
        for (; i < preambleEnd; i++) {
          const m = lines[i]
          if (/^\S/.test(m) && !/^\s/.test(m) && /^(Allocating common symbols|Discarded input sections|Memory Configuration|As-needed library)/.test(m)) {
            i--
            break
          }
          if (!m.trim()) continue
          if (/^\S/.test(m)) member = m.trim()
          else if (member) {
            const r = m.trim().match(/^(.*?)(?:\s+\(([^()]*)\))?$/)
            const ref = splitObjectRef(member)
            inclusions.push({ object: ref.object, library: ref.library, referencedBy: (r?.[1] ?? m).trim(), symbol: r?.[2] })
            member = null
          }
        }
        continue
      }
      if (/^Allocating common symbols\s*$/.test(l)) {
        i++
        for (; i < preambleEnd; i++) {
          const m = lines[i]
          if (/^Common symbol\s+size\s+file/.test(m) || !m.trim()) continue
          if (/^(Discarded input sections|Memory Configuration|Archive member)/.test(m)) {
            i--
            break
          }
          const full = m.match(/^(\S+)\s+(0x[0-9a-fA-F]+)\s+(.+)$/)
          if (full) {
            commonSizes.set(full[1], parseHex(full[2]))
            continue
          }
          const nameOnly = m.match(/^(\S+)\s*$/)
          if (nameOnly && i + 1 < preambleEnd) {
            const nxt = lines[i + 1].match(/^\s+(0x[0-9a-fA-F]+)\s+(.+)$/)
            if (nxt) {
              commonSizes.set(nameOnly[1], parseHex(nxt[1]))
              i++
            }
          }
        }
        continue
      }
      if (/^Discarded input sections\s*$/.test(l)) {
        i++
        let pendingName: string | null = null
        for (; i < preambleEnd; i++) {
          const m = lines[i]
          if (/^\S/.test(m)) {
            i--
            break
          }
          if (!m.trim() || /\(size before relaxing\)/.test(m)) continue
          const full = m.match(RE_INPUT_FULL)
          if (full) {
            const size = parseHex(full[3])
            if (size > 0) discarded.push({ name: full[1], address: parseHex(full[2]), size, ...splitObjectRef(full[4]) })
            pendingName = null
            continue
          }
          const only = m.match(/^ (\S+)\s*$/)
          if (only) {
            pendingName = only[1]
            continue
          }
          const tail = m.match(RE_ADDR_SIZE_REST)
          if (tail && pendingName) {
            const size = parseHex(tail[2])
            if (size > 0) discarded.push({ name: pendingName, address: parseHex(tail[1]), size, ...splitObjectRef(tail[3].trim()) })
            pendingName = null
          }
        }
      }
    }

    /* ── Memory Configuration ── */
    if (memStart >= 0) {
      for (i = memStart + 1; i < n; i++) {
        const l = lines[i]
        if (!l.trim() || /^Name\s+Origin\s+Length/.test(l)) continue
        if (/^Linker script and memory map/.test(l)) break
        const m = l.match(RE_REGION)
        if (!m) break
        if (m[1] === '*default*') continue
        regions.push({ name: m[1], space: 'mem', origin: parseHex(m[2]), length: parseHex(m[3]), attributes: m[4] || undefined })
      }
    }

    /* ── Linker script and memory map ── */
    /* declared via `as` so control-flow narrowing doesn't pin them to null (they change inside closures) */
    let sec = null as (typeof sections)[number] | null
    let chunk = null as Contribution | null
    let pending: Pending | null = null
    let postOutput = false
    let discarding = false
    let lastAssign = ''

    const newSection = (name: string, addr: number, size: number, rest: string) => {
      const lm = rest.match(RE_LOAD_ADDR)
      const s: (typeof sections)[number] = {
        name,
        space: 'mem',
        address: addr,
        size,
        contributions: [],
        _postOutput: postOutput,
        _order: sections.length,
      }
      if (lm) s.loadAddress = parseHex(lm[1])
      sections.push(s)
      sec = s
      chunk = null
      lastAssign = ''
    }
    const newChunk = (name: string, addr: number, size: number, objRef: string) => {
      if (discarding) {
        chunk = null
        return
      }
      if (!sec) {
        newSection('(orphan)', addr, 0, '')
        sec!.synthetic = true
      }
      const s = sec!
      const fill = name === '*fill*'
      const c: Contribution = { name, address: addr, size }
      if (fill) {
        c.fill = true
        /* reservations made with ". = . + _Min_Heap_Size" show up as fill */
        if (/heap/i.test(lastAssign)) {
          c.kind = 'heap'
          c.fill = false
          c.linkerGenerated = true
          c.name = 'heap reservation'
        } else if (/stack/i.test(lastAssign)) {
          c.kind = 'stack'
          c.fill = false
          c.linkerGenerated = true
          c.name = 'stack reservation'
        }
      } else {
        const ref = objRef.trim()
        if (ref && !/^linker stubs$/i.test(ref)) Object.assign(c, splitObjectRef(ref))
        else c.linkerGenerated = true
      }
      s.contributions.push(c)
      chunk = c
      lastAssign = ''
    }

    const start = mapStart >= 0 ? mapStart + 1 : n
    /* XC32 prints output sections one column to the right */
    const shift = mapStart >= 0 && needsOneColumnShift(lines, start)
    for (i = start; i < n; i++) {
      if (ctx.progress && i % progressEvery === 0) ctx.progress(i / n)
      const line = lines[i]
      const raw = shift && line[0] === ' ' ? line.slice(1) : line
      if (!raw.trim()) continue
      if (/^Cross Reference Table\s*$/.test(raw)) break
      if (/\(size before relaxing\)\s*$/.test(raw)) continue

      if (pending) {
        const m = raw.match(RE_ADDR_SIZE_REST)
        const p = pending
        pending = null
        if (m) {
          if (p.type === 'out') newSection(p.name, parseHex(m[1]), parseHex(m[2]), m[3] ?? '')
          else newChunk(p.name, parseHex(m[1]), parseHex(m[2]), m[3] ?? '')
          continue
        }
        if (p.type === 'out') {
          /* header without address: an empty or unsized output section */
          newSection(p.name, 0, 0, '')
          sections[sections.length - 1].synthetic = true
        }
        /* fall through and handle this line normally */
      }

      /* column 0: output section headers & directives */
      if (raw[0] !== ' ' && raw[0] !== '\t') {
        const out = raw.match(/^OUTPUT\((.+)\)\s*$/)
        if (out) {
          /* Microchip's best-fit allocator lists allocated sections after OUTPUT() */
          if (!mchp) postOutput = true
          discarding = false
          sec = null
          chunk = null
          const parts = out[1].trim().match(/^(.*\S)\s+(\S+)$/)
          if (parts) {
            target.output = parts[1]
            target.outputFormat = parts[2]
            const a = archFromFormat(parts[2])
            target.arch ??= a.arch
            target.archName ??= a.archName
            target.endian ??= a.endian
            if (a.bits === 64) target.addressBits = 64
          }
          continue
        }
        if (/^(LOAD|START GROUP|END GROUP|INPUT|GROUP|TARGET|SEARCH_DIR|STARTUP|OUTPUT_FORMAT|OUTPUT_ARCH|ENTRY|PROVIDE|INSERT|NOCROSSREFS|Address of section|Archive member|Allocating|Discarded|Memory region|As-needed)\b/.test(raw)) {
          continue
        }
        if (/^\/DISCARD\//.test(raw)) {
          discarding = true
          sec = null
          chunk = null
          continue
        }
        const full = raw.match(RE_SECTION_FULL)
        if (full) {
          discarding = false
          newSection(full[1], parseHex(full[2]), parseHex(full[3]), full[4] ?? '')
          continue
        }
        const only = raw.match(/^(\S+)\s*$/)
        if (only && !/[*()]/.test(only[1])) {
          discarding = false
          pending = { type: 'out', name: only[1] }
        }
        continue
      }

      /* one-space indent: input section / *fill* / wildcard pattern */
      if (raw[0] === ' ' && raw[1] !== ' ') {
        const m = raw.match(RE_INPUT_FULL)
        if (m) {
          newChunk(m[1], parseHex(m[2]), parseHex(m[3]), m[4] ?? '')
          continue
        }
        const only = raw.match(/^ (\S+)\s*$/)
        if (only && !/^[*(]|^KEEP|^SORT|^EXCLUDE_FILE/.test(only[1]) && !/[[\]]/.test(only[1])) pending = { type: 'in', name: only[1] }
        continue
      }

      /* deeper indent: symbol definition or linker assignment */
      const ms = raw.match(RE_ADDR_LINE)
      if (!ms || discarding) continue
      const addr = parseHex(ms[1])
      const rest = ms[2].trim()
      if (!rest) continue
      const isAssign = /^\.\s*=/.test(rest) || /^PROVIDE(_HIDDEN)?\s*\(/.test(rest) || /^[A-Za-z_.$][\w.$@]*\s*=\s*/.test(rest) || /^(ASSERT|\*\(|KEEP|SORT|FILL|BYTE|SHORT|LONG|QUAD|SQUAD|CREATE_OBJECT_SYMBOLS)\b/.test(rest)
      if (isAssign) {
        lastAssign = rest
        const def = rest.match(/^(?:PROVIDE(?:_HIDDEN)?\s*\(\s*)?([A-Za-z_.$][\w.$@]*)\s*=/)
        if (def && def[1] !== '.') {
          symbols.push({
            name: def[1],
            address: addr,
            linkerGenerated: true,
            type: sec ? undefined : 'abs',
            binding: 'global',
          })
        }
        continue
      }
      if (postOutput) continue
      /* a real symbol defined by an object file (demangled C++ names may contain spaces) */
      const name = rest
      const sym: MapSymbol = { name, address: addr, binding: 'global' }
      const common = commonSizes.get(name)
      if (common !== undefined) {
        sym.size = common
        sym.sizeSource = 'map'
      }
      if (chunk && sec && chunk === sec.contributions[sec.contributions.length - 1]) {
        sym.section = sections.length - 1
        sym.contribution = sec.contributions.length - 1
      } else if (sec) {
        sym.section = sections.length - 1
      }
      symbols.push(sym)
    }
    if (pending && (pending as Pending).type === 'out') newSection((pending as Pending).name, 0, 0, '')

    if (!sections.length && !regions.length) throw new MapParseError('No output sections were found in the memory map.')

    classifyStructurally(sections, warn)
    if (mchp) {
      for (const s of sections) {
        if (/^__c30_|^\.info\b|^__(xc16|c30)_info/.test(s.name)) {
          s.kind = 'debug'
          s.alloc = 'noalloc'
        } else if (/^__F[A-Z0-9]+$|^\.config_|^__CONFIG|^\.config\b/.test(s.name)) {
          s.kind = 'config'
          s.alloc = 'load'
        }
      }
    }

    /* ── target / variant ── */
    let spaces: ParsedMap['spaces']
    const reportedTotals: NonNullable<ParsedMap['reportedTotals']> = []
    const regionNames = new Set(regions.map((r) => r.name))
    if (mchp === 'xc32') {
      variant = 'xc32'
      target.arch = 'pic32'
      target.archName = 'PIC32 (MIPS32)'
      const dev = text.match(/[\\/]proc[\\/](3\d\w+)[\\/]/i) ?? text.match(/-mprocessor=(\w+)/i)
      if (dev) target.device = `PIC${dev[1].toUpperCase()}`
      reportedTotals.push(...xc32ReportedTotals(lines, regionNames))
    } else if (mchp === 'xc16') {
      variant = 'xc16'
      target.arch = 'pic24'
      target.archName = target.archName ?? 'PIC24 / dsPIC'
      const dev = text.match(/[\\/]p(\d{2}[a-z]{1,2}\d+\w*)\.(?:gld|o)\b/i) ?? text.match(/-p(\d{2}[A-Z]{1,2}\d+\w*)\b/)
      if (dev) target.device = `${/^33|^30/.test(dev[1]) ? 'dsPIC' : 'PIC'}${dev[1].toUpperCase()}`
      const report = parseXc16Report(lines)
      assignXc16Spaces(sections, report)
      for (const r of regions) r.space = /^data$|^x?data_?mem|^ram/i.test(r.name) ? 'data' : 'program'
      for (const y of symbols) if (y.section !== undefined) y.space = sections[y.section].space
      spaces = XC16_SPACES
      reportedTotals.push(...xc16ReportedTotals(report, regionNames))
    }
    const gccVer = text.match(/(?:arm-none-eabi|avr|riscv\d*-[\w-]+|xtensa-[\w-]+|msp430-elf|aarch64-[\w-]+)[\\/](\d+\.\d+(?:\.\d+)?)[\\/]/)
    if (gccVer) version = gccVer[1]
    refineTarget(target, text.slice(0, 2_000_000))
    if (target.arch === 'avr') applyAvrDevice(target, regions)

    const name =
      variant === 'xc32' ? 'MPLAB XC32 (GNU ld)' : variant === 'xc16' ? 'MPLAB XC16 (GNU ld)' : 'GNU ld'

    return {
      format: { id: 'gnu-ld', name, vendor: variant ? 'Microchip' : 'GNU', version, variant, confidence: 0 },
      target,
      spaces,
      regions,
      reportedTotals,
      sections: sections.map(({ _postOutput: _p, _order: _o, ...s }) => s),
      symbols,
      discarded,
      inclusions,
      warnings: warn.list(),
    }
  },
}

/**
 * Decide kind/alloc for every section:
 *  - names first (classify.ts);
 *  - R1: emitted after OUTPUT() → not allocated (debug / metadata);
 *  - R2: sized sections sharing a run address with another unknown section → not allocated;
 *  - R4: a section whose load address differs from its run address but whose load
 *        range is already claimed by another section holds no image bytes (NOLOAD).
 */
function classifyStructurally(sections: Array<ParsedSection & { _postOutput: boolean }>, warn: WarningSink): void {
  for (const s of sections) {
    let kind: SectionKind = classifySection(s.name, s.attributes)
    if (s._postOutput && kind !== 'debug') kind = s.size > 0 || kind === 'other' ? 'debug' : kind
    s.kind = kind
    s.alloc = kind === 'debug' ? 'noalloc' : kind === 'bss' || kind === 'noinit' || kind === 'heap' || kind === 'stack' ? 'nobits' : 'load'
    /* heap/stack reservation fills inside a combined section */
    const reservationKinds = new Set(s.contributions.filter((c) => c.linkerGenerated && (c.kind === 'heap' || c.kind === 'stack')).map((c) => c.kind))
    if (reservationKinds.size && (kind === 'stack' || kind === 'heap' || kind === 'other')) {
      s.alloc = 'nobits'
      if (kind === 'other') s.kind = reservationKinds.has('stack') ? 'stack' : 'heap'
    }
    /* input-section level kinds that clearly differ from the output section (e.g. .rodata inside .text, .vectors in AVR .text) */
    if (s.alloc !== 'noalloc') {
      for (const c of s.contributions) {
        if (c.kind || c.fill) continue
        const ck = classifySectionName(c.name)
        if (ck !== 'other' && ck !== s.kind && ck !== 'debug' && compatible(s.kind!, ck)) c.kind = ck
      }
      /* an unrecognized output section whose input sections all agree takes their kind (".ARM" holding .ARM.exidx → rodata) */
      if (s.kind === 'other') {
        const kinds = new Set(s.contributions.filter((c) => !c.fill && c.size > 0).map((c) => c.kind ?? 'other'))
        if (kinds.size === 1) {
          const only = [...kinds][0]
          if (only !== 'other') {
            s.kind = only
            for (const c of s.contributions) if (c.kind === only) delete c.kind
          }
        }
      }
    }
  }

  const sized = sections.filter((s) => s.size > 0 && s.alloc !== 'noalloc')

  /* R2: unknown sections aliasing another section's run address are metadata */
  const byVma = new Map<number, typeof sized>()
  for (const s of sized) {
    const g = byVma.get(s.address)
    if (g) g.push(s)
    else byVma.set(s.address, [s])
  }
  for (const g of byVma.values()) {
    if (g.length < 2) continue
    for (const s of g) {
      if (s.kind === 'other' && s.address === 0) {
        s.kind = 'debug'
        s.alloc = 'noalloc'
      }
    }
  }

  /* R4: load-address claims */
  const candidates = sections.filter((s) => s.size > 0 && s.alloc !== 'noalloc' && s.loadAddress !== undefined && s.loadAddress !== s.address)
  const byLma = new Map<number, typeof candidates>()
  for (const s of candidates) {
    const g = byLma.get(s.loadAddress!)
    if (g) g.push(s)
    else byLma.set(s.loadAddress!, [s])
  }
  const noImage = new Set<(typeof candidates)[number]>()
  for (const g of byLma.values()) if (g.length > 1) g.forEach((s) => noImage.add(s))
  const taken: Array<[number, number]> = []
  for (const s of candidates) {
    if (noImage.has(s) || s.alloc === 'nobits') continue
    const a = s.loadAddress!
    const b = a + s.size
    if (taken.some(([x, y]) => a < y && b > x)) noImage.add(s)
    else taken.push([a, b])
  }
  for (const s of noImage) {
    if (s.alloc === 'nobits') {
      delete s.loadAddress
      continue
    }
    if (s.kind === 'data' || s.kind === 'other') {
      s.kind = 'noinit'
      s.alloc = 'nobits'
      delete s.loadAddress
      warn.add(`${s.name}: shares its load address with another section, so it holds no image bytes (treated as NOLOAD / no-init)`)
    }
  }
  /* nobits sections never carry an initializer image */
  for (const s of sections) if (s.alloc === 'nobits') delete s.loadAddress

  /* sections whose image bytes the map cannot confirm */
  for (const s of candidates) {
    if (s.alloc !== 'load' || s.kind !== 'other') continue
    const end = s.loadAddress! + s.size
    if (!sized.some((t) => t !== s && (t.loadAddress ?? t.address) >= end)) s.uncertain = true
  }
}

/** Whether an input-section kind may override its output section's kind. */
function compatible(outer: SectionKind, inner: SectionKind): boolean {
  const rom: SectionKind[] = ['vectors', 'code', 'rodata', 'config', 'eeprom', 'other']
  const ram: SectionKind[] = ['data', 'bss', 'noinit', 'heap', 'stack', 'other']
  return (rom.includes(outer) && rom.includes(inner)) || (ram.includes(outer) && ram.includes(inner))
}
