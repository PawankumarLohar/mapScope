/**
 * MapScope normalized model — the contract between every map-file parser, the
 * analysis engine and the UI.
 *
 *   text ──parser──▶ ParsedMap ──finalize()──▶ LinkMap ──analyze()──▶ Analysis
 *
 * Rules
 *  - Pure, JSON-serializable data (no class instances, Maps, Sets or functions):
 *    it crosses the Web Worker boundary and is exported as JSON.
 *  - Addresses and sizes are numbers in the ADDRESS UNITS of their address space
 *    (bytes for almost every target; words for PIC16 program memory, C2000, …).
 *    See {@link AddressSpace}.
 *  - Toolchain-neutral: anything format-specific lives in free-text fields
 *    (`attributes`, `group`, `format.variant`) or in {@link ReportedTotal}s.
 */

/* ────────────────────────────── formats ────────────────────────────── */

export const FORMAT_IDS = [
  'gnu-ld', // GNU ld / binutils (arm-none-eabi, avr, riscv, xtensa, msp430-elf, Microchip XC16/XC32, …)
  'lld', // LLVM lld
  'armlink', // Arm Compiler 5/6 armlink (Keil MDK)
  'iar', // IAR ILINK
  'iar-xlink', // IAR XLINK (legacy)
  'ti', // Texas Instruments CGT linker (Arm, MSP430, C2000, C6000)
  'xc8', // Microchip MPLAB XC8 (PIC mode) / HI-TECH
  'mplink', // Microchip MPLINK (MPASM / C18, legacy)
  'sdcc', // SDCC aslink / sdld (8051, STM8, Z80, HC08)
  'renesas', // Renesas Optimizing Linker (CC-RX, CC-RL, CC-RH)
  'tasking', // TASKING VX-toolset linker/locator
  'codewarrior', // NXP / Freescale CodeWarrior
  'cosmic', // COSMIC clnk
  'ghs', // Green Hills elxr
  'generic', // heuristic fallback for unknown formats
] as const
export type FormatId = (typeof FORMAT_IDS)[number]

export interface FormatInfo {
  id: FormatId
  /** Display name, e.g. "GNU ld", "Arm Compiler 6 (armlink)", "IAR ILINK", "MPLAB XC8". */
  name: string
  /** e.g. "GNU", "LLVM", "Arm", "IAR Systems", "Texas Instruments", "Microchip". */
  vendor?: string
  /** Version string as written in the file, e.g. "V9.30.1.335/W64 for ARM", "15.3.1". */
  version?: string
  /** Free-form sub-flavour: "xc16", "xc32", "esp-idf", "armcc5", "armclang6", "c2000", … */
  variant?: string
  /** Detection confidence 0..1 (1 = unmistakable signature). */
  confidence: number
}

/* ─────────────────────────── address spaces ─────────────────────────── */

/**
 * Harvard targets have several address spaces whose addresses overlap
 * (PIC program vs data memory, 8051 CODE/DATA/XDATA, C2000 PAGE 0/1).
 * Von-Neumann targets use the single default space {@link DEFAULT_SPACE}.
 */
export interface AddressSpace {
  /** Stable id referenced by regions/sections/symbols: "mem" (default), "code", "data", "eeprom", "xdata", "idata", "bit", "config", … */
  id: string
  /** Human label: "Memory", "Program memory", "Data memory", "EEPROM". */
  name: string
  /** Unit that addresses and sizes in this space are expressed in: "byte", "word", "PC unit", "bit". */
  unit: string
  /**
   * Bytes per address unit, used to convert to bytes for cross-space totals:
   * 1 for byte-addressed, 2 for C2000 16-bit words, 1.5 for dsPIC PC units
   * (3-byte instruction per 2 PC units), 2 for PIC16 14-bit program words (as stored in HEX).
   */
  bytesPerUnit: number
  /** Meaningful bits per unit when not 8 × bytesPerUnit (e.g. 14 for PIC16 program words). */
  bitsPerUnit?: number
}

export const DEFAULT_SPACE: AddressSpace = { id: 'mem', name: 'Memory', unit: 'byte', bytesPerUnit: 1 }

/* ─────────────────────────────── regions ─────────────────────────────── */

export type RegionKind = 'flash' | 'rom' | 'ram' | 'eeprom' | 'external' | 'other'

/** A physical / declared memory region (GNU MEMORY{}, TI MEMORY, armlink execution-region Max, IAR place-in range, XC8 class range …). */
export interface MemoryRegion {
  name: string
  /** AddressSpace.id */
  space: string
  /** Start address in address units. */
  origin: number
  /** Capacity in address units; 0 when unknown. */
  length: number
  /** Raw attribute string as written ("xrw", "RX", "R  X", "RWIX"). */
  attributes?: string
  /** Parser hint; finalize() infers it from name/attributes/contents when absent. */
  kind?: RegionKind
  /** "Used" as reported by the toolchain itself (TI MEMORY CONFIGURATION, XC8 summary, …), in address units. */
  reportedUsed?: number
  /** True when the region was not declared in the map but derived from section placement (capacity unknown). */
  synthetic?: boolean
  /** TI C2000 PAGE number, if any. */
  page?: number
  note?: string
}

/* ─────────────────────────────── sections ─────────────────────────────── */

/**
 * Semantic kind of memory — what the textbook diagram colours by.
 * Canonical bottom-to-top order of a classic memory layout is
 * vectors → code → rodata → data → bss → noinit → heap → (free) → stack.
 */
export const SECTION_KINDS = [
  'vectors', // interrupt / reset vector table
  'code', // executable text
  'rodata', // constants, strings, init/copy tables, unwind tables
  'data', // initialized read-write data (run-time copy)
  'bss', // zero-initialized data
  'noinit', // uninitialized / persistent RAM (not cleared at reset)
  'heap',
  'stack',
  'eeprom', // data EEPROM contents
  'config', // configuration words / fuses / ID locations / option bytes
  'other', // allocated but unclassified
  'debug', // not part of target memory (debug info, comments, attributes)
] as const
export type SectionKind = (typeof SECTION_KINDS)[number]

/**
 * How a section occupies memory:
 *  - load    bytes are stored in the image (code, rodata, data initializers)
 *  - nobits  has a run-time address range but no bytes in the image (bss, noinit, heap, stack)
 *  - noalloc not part of target memory at all (debug info, comments)
 */
export type AllocType = 'load' | 'nobits' | 'noalloc'

/**
 * A contiguous output unit placed by the linker: GNU/lld/TI output section,
 * armlink execution region, IAR placement block, XC8 psect, SDCC area,
 * Renesas section. Sections may be heterogeneous (armlink ER_IROM1 holds
 * vectors + code + rodata): then each {@link Contribution} carries its own kind.
 */
export interface Section {
  name: string
  /** AddressSpace.id */
  space: string
  /** Run-time address (VMA) in address units. */
  address: number
  /** Run-time size in address units. */
  size: number
  /** Load address (LMA) when it differs from `address` (initializer image of .data, copied code …). */
  loadAddress?: number
  /** Size of the load image when it differs from `size` (armlink compressed RW, IAR packed initializers). */
  loadSize?: number
  /** Address space of the load image when it differs from `space` (rare: Harvard targets copying across spaces). */
  loadSpace?: string
  kind: SectionKind
  alloc: AllocType
  /** Run region name. Set by the parser when the map states it, otherwise by finalize() from addresses. */
  region?: string
  /** Region holding the load image (when loadAddress is set). */
  loadRegion?: string
  /** Raw type/attributes for display: "Code RO", "UNINITIALIZED", "rw data", "CODE", "NOLOAD". */
  attributes?: string
  /** Toolchain grouping: armlink load/execution region, XC8 class, IAR block, TI GROUP, SDCC space … */
  group?: string
  /** Input sections / object contributions, address-ordered. May be empty. */
  contributions: Contribution[]
  /** The map cannot prove whether bytes of this section are in the image (see GNU ld classification). */
  uncertain?: boolean
  /** Created by the parser/finalizer rather than read from the map (e.g. orphan holder). */
  synthetic?: boolean
}

/** One input section (or psect, or module part) placed inside a Section. */
export interface Contribution {
  /** Input section name: ".text.main", "RESET", ".rodata.str1.4", "maintext", "CSEG". */
  name: string
  address: number
  size: number
  /** Object file as written in the map (path or file name). Undefined for linker-generated content / fill. */
  object?: string
  /** Archive / library the object came from (file name or path), if any. */
  library?: string
  /** Alignment padding / *fill* / PAD rows / gaps. */
  fill?: boolean
  linkerGenerated?: boolean
  /** Per-contribution kind when it differs from the section's (heterogeneous sections). */
  kind?: SectionKind
  /** Per-contribution alloc when it differs from the section's. */
  alloc?: AllocType
  /** Raw type/attributes as written ("Code RO", "ro code", "Zero RW"). */
  attributes?: string
}

/* ─────────────────────────────── symbols ─────────────────────────────── */

export type SymbolType = 'func' | 'object' | 'section' | 'abs' | 'unknown'
export type SymbolBinding = 'global' | 'local' | 'weak'

export interface MapSymbol {
  name: string
  address: number
  /** Size in address units; undefined when unknown. */
  size?: number
  /** "map" when the map states the size, "derived" when computed from address deltas by finalize(). */
  sizeSource?: 'map' | 'derived'
  type?: SymbolType
  binding?: SymbolBinding
  /** Index into LinkMap.sections (filled by finalize() from address when the parser can't). */
  section?: number
  /** Index into sections[section].contributions. */
  contribution?: number
  object?: string
  library?: string
  /** AddressSpace.id; defaults to the containing section's space or "mem". */
  space?: string
  /** Linker-defined symbols ($$-symbols, __bss_start__, _estack, Image$$...). */
  linkerGenerated?: boolean
  /** Other names at the same address that were merged into this entry. */
  aliases?: string[]
}

/* ───────────────────────────── extra facts ───────────────────────────── */

/**
 * Declarative description of how analyze() should compute the number that a
 * {@link ReportedTotal} reports, so the two can be compared automatically.
 * All filters are ANDed; omitted filters match everything.
 *
 * Examples
 *  armlink "Total RO Size (Code + RO Data)" → { kinds: ['vectors','code','rodata'], measure: 'size' }
 *  armlink "Total ROM Size"                 → { alloc: ['load'], measure: 'image' }
 *  TI MEMORY CONFIGURATION FLASH used       → { region: 'FLASH' }
 *  XC8 "Program space used"                 → { space: 'code', alloc: ['load'] }
 */
export interface TotalQuery {
  /** Effective kinds to include (contribution-level kinds are honoured). */
  kinds?: SectionKind[]
  alloc?: AllocType[]
  space?: string
  /** When set: sum of the placements in this region (see `role`). */
  region?: string
  /** With `region`: which placements count. Default "both". */
  role?: 'run' | 'load' | 'both'
  /** "size" = run-time size (default); "image" = bytes stored in the image (loadSize ?? size, load alloc only). */
  measure?: 'size' | 'image'
  /** Section names to exclude (exact match), e.g. heap/stack reservations a toolchain does not count. */
  excludeSections?: string[]
}

/** A total printed by the toolchain itself — ground truth to cross-check the parser. */
export interface ReportedTotal {
  /** Stable key, e.g. "armlink.totalRO", "iar.readonlyCode", "xc8.program", "ti.region.FLASH.used". */
  key: string
  /** Label as printed: "Total RO Size (Code + RO Data)". */
  label: string
  value: number
  /** "bytes" | "words" | … */
  unit: string
  space?: string
  /** Capacity when the toolchain prints "used X of Y". */
  of?: number
  /** Original line. */
  raw?: string
  /** How to recompute this value from the parsed model; omit when not comparable. */
  query?: TotalQuery
  /** Allowed absolute difference when comparing (default 0). */
  tolerance?: number
}

/** Why an archive member was linked in (GNU "Archive member included …", armlink cross references). */
export interface InclusionReason {
  object: string
  library?: string
  referencedBy: string
  symbol?: string
}

export interface TargetInfo {
  /** Normalized architecture id: "arm", "aarch64", "avr", "pic", "pic24", "dspic", "pic32", "msp430", "riscv", "xtensa", "c2000", "c6000", "8051", "stm8", "z80", "hc08", "hcs12", "rx", "rl78", "rh850", "tricore", "ppc", "mips", "x86", "x86_64", … */
  arch?: string
  /** Display name, e.g. "Arm Cortex-M7", "PIC16 (enhanced mid-range)", "Xtensa LX6". */
  archName?: string
  /** Device / part number when the map reveals it, e.g. "STM32H723ZG", "PIC16F18877". */
  device?: string
  endian?: 'little' | 'big'
  /** Address width in bits (16, 24, 32, 64) — used for hex formatting. */
  addressBits?: number
  entry?: { address?: number; symbol?: string }
  /** Output image name, e.g. "firmware.elf", "blinky.axf". */
  output?: string
  /** e.g. "elf32-littlearm". */
  outputFormat?: string
  /** Short notes explaining how arch/device were inferred. */
  evidence?: string[]
}

/* ───────────────────────────── containers ───────────────────────────── */

/** What a parser returns. finalize() completes it into a {@link LinkMap}. */
export interface ParsedMap {
  format: FormatInfo
  target?: TargetInfo
  /** Omit for single-space (von Neumann) targets. */
  spaces?: AddressSpace[]
  regions: MemoryRegion[]
  sections: ParsedSection[]
  symbols: MapSymbol[]
  reportedTotals?: ReportedTotal[]
  warnings?: string[]
  /** Input sections the linker removed (GNU --gc-sections, armlink unused-section removal). */
  discarded?: Contribution[]
  inclusions?: InclusionReason[]
}

/** A section as produced by a parser: kind/alloc may be left for classify() to decide. */
export type ParsedSection = Omit<Section, 'kind' | 'alloc'> & { kind?: SectionKind; alloc?: AllocType }

export interface SourceInfo {
  name: string
  bytes: number
  lines: number
}

/** A complete, normalized link map. */
export interface LinkMap {
  format: FormatInfo
  target: TargetInfo
  spaces: AddressSpace[]
  regions: MemoryRegion[]
  sections: Section[]
  symbols: MapSymbol[]
  reportedTotals: ReportedTotal[]
  warnings: string[]
  discarded: Contribution[]
  inclusions: InclusionReason[]
  source: SourceInfo
  /** Hex digits used to print addresses (4, 6, 8 or 16). */
  addressDigits: number
}

/* ───────────────────────────── parser API ───────────────────────────── */

export interface ParserContext {
  fileName: string
  /** Optional progress callback, fraction 0..1. */
  progress?: (fraction: number) => void
}

export interface MapParser {
  id: FormatId
  /** Display name for the format. */
  name: string
  /**
   * Confidence 0..1 that `sample` (the first ~256 KB of the file) is this format.
   * Must be fast, pure and never throw. Use ≥ 0.9 only for unmistakable signatures.
   */
  detect(sample: string): number
  /**
   * Parse the whole file. Throw a {@link MapParseError} when the file is not
   * usable; push recoverable problems to `warnings`.
   */
  parse(text: string, ctx: ParserContext): ParsedMap
}

export class MapParseError extends Error {
  override name = 'MapParseError'
}

/* ───────────────────────────── analysis ───────────────────────────── */

/** User overrides applied by analyze(). Keys are section indexes / region names. */
export interface Overrides {
  sections?: Record<number, { kind?: SectionKind; alloc?: AllocType }>
  regions?: Record<string, { length?: number; kind?: RegionKind }>
}

/** One band of a vertical memory diagram. */
export interface Placement {
  /** Index into LinkMap.sections. */
  section: number
  /** For heterogeneous sections split into same-kind runs: index of the first contribution in this run. */
  firstContribution?: number
  /** Number of contributions in this run. */
  contributionCount?: number
  /** Label: section name, or "ER_IROM1 · Code" for a split run. */
  name: string
  kind: SectionKind
  /** "run" = the section's run-time location; "load" = the initializer image stored elsewhere (e.g. .data copy in flash). */
  role: 'run' | 'load'
  start: number
  size: number
}

export interface Gap {
  start: number
  size: number
}

export interface RegionUsage {
  region: MemoryRegion
  /** Region kind after inference/overrides. */
  kind: RegionKind
  /** Capacity in address units (0 = unknown). */
  capacity: number
  /** used = usedRun + usedLoad (address units). */
  used: number
  usedRun: number
  usedLoad: number
  /** capacity − used, or null when capacity is unknown. */
  free: number | null
  /** 0..100+, or null when capacity is unknown. */
  percent: number | null
  /** Bytes-or-units per kind placed in this region (run + load roles). */
  byKind: Partial<Record<SectionKind, number>>
  /** Ascending by address. Excludes noalloc. */
  placements: Placement[]
  /** Unused ranges inside [origin, origin+capacity) (or inside the placed span when capacity is unknown). */
  gaps: Gap[]
  /** Indexes of sections that RUN in this region. */
  sections: number[]
}

export interface KindTotal {
  kind: SectionKind
  space: string
  /** Run-time size (address units). */
  size: number
  /** Size stored in the image (load bytes), e.g. data initializers. */
  imageSize: number
  sections: number
}

/** GNU size(1)-style summary in BYTES (converted with bytesPerUnit). */
export interface SizeSummary {
  /** code + rodata + vectors + config + eeprom (bytes in non-writable memory). */
  text: number
  /** Initialized data. */
  data: number
  /** bss + noinit + heap + stack. */
  bss: number
  /** text + data — what the image occupies in non-volatile memory. */
  rom: number
  /** data + bss — what lives in RAM at run time. */
  ram: number
}

export interface ModuleUsage {
  /** Object file key as in contributions (path or name). */
  object: string
  /** Display name (file name without directories). */
  name: string
  library?: string
  byKind: Partial<Record<SectionKind, number>>
  /** Non-volatile footprint: code + rodata + vectors + config + data initializers. */
  rom: number
  /** Run-time RAM footprint: data + bss + noinit + heap + stack. */
  ram: number
  /** Sum of all allocated contributions. */
  total: number
  contributions: number
  symbols: number
}

export interface LibraryUsage {
  /** Library file name, or "(application)" for objects not from a library, "(linker)" for linker-generated. */
  library: string
  byKind: Partial<Record<SectionKind, number>>
  rom: number
  ram: number
  total: number
  objects: number
}

export interface TotalCheck {
  key: string
  label: string
  reported: number
  computed: number
  unit: string
  ok: boolean
  note?: string
}

export interface Analysis {
  regions: RegionUsage[]
  kindTotals: KindTotal[]
  size: SizeSummary
  modules: ModuleUsage[]
  libraries: LibraryUsage[]
  checks: TotalCheck[]
  /** Section indexes that are not placed in any region (and are allocated). */
  unplaced: number[]
}
