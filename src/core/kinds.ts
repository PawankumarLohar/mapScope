import type { AllocType, RegionKind, SectionKind } from './model.ts'

export interface KindInfo {
  /** Short label: "Code". */
  label: string
  /** Textbook-style label used in the vertical memory diagram: "Text (read-only code)". */
  textbook: string
  /** Alloc type a section of this kind has when nothing else is known. */
  alloc: AllocType
  /** Whether this kind occupies non-volatile memory (image bytes). */
  nonVolatile: boolean
  /** Whether this kind occupies RAM at run time. */
  ram: boolean
  description: string
}

export const KIND_INFO: Record<SectionKind, KindInfo> = {
  vectors: {
    label: 'Vectors',
    textbook: 'Vector table',
    alloc: 'load',
    nonVolatile: true,
    ram: false,
    description: 'Interrupt and reset vector table.',
  },
  code: {
    label: 'Code',
    textbook: 'Text (code)',
    alloc: 'load',
    nonVolatile: true,
    ram: false,
    description: 'Executable machine code (.text).',
  },
  rodata: {
    label: 'Read-only data',
    textbook: 'Read-only data',
    alloc: 'load',
    nonVolatile: true,
    ram: false,
    description: 'Constants, strings, initializer and unwind tables (.rodata).',
  },
  data: {
    label: 'Initialized data',
    textbook: 'Initialized data',
    alloc: 'load',
    nonVolatile: false,
    ram: true,
    description: 'Read-write variables with initial values (.data). Their initial values are stored in the image and copied to RAM at start-up.',
  },
  bss: {
    label: 'BSS',
    textbook: 'Uninitialized data (BSS)',
    alloc: 'nobits',
    nonVolatile: false,
    ram: true,
    description: 'Zero-initialized variables (.bss). Occupies RAM, not image bytes.',
  },
  noinit: {
    label: 'No-init',
    textbook: 'No-init data',
    alloc: 'nobits',
    nonVolatile: false,
    ram: true,
    description: 'Variables that are not initialized at reset (.noinit, persistent).',
  },
  heap: {
    label: 'Heap',
    textbook: 'Heap',
    alloc: 'nobits',
    nonVolatile: false,
    ram: true,
    description: 'Memory reserved for dynamic allocation (malloc). Grows upward.',
  },
  stack: {
    label: 'Stack',
    textbook: 'Stack',
    alloc: 'nobits',
    nonVolatile: false,
    ram: true,
    description: 'Memory reserved for the call stack. Grows downward.',
  },
  eeprom: {
    label: 'EEPROM',
    textbook: 'EEPROM data',
    alloc: 'load',
    nonVolatile: true,
    ram: false,
    description: 'Initial contents of data EEPROM.',
  },
  config: {
    label: 'Config',
    textbook: 'Configuration',
    alloc: 'load',
    nonVolatile: true,
    ram: false,
    description: 'Configuration words, fuses, option bytes, ID locations, boot headers.',
  },
  other: {
    label: 'Other',
    textbook: 'Other',
    alloc: 'load',
    nonVolatile: true,
    ram: false,
    description: 'Allocated content that could not be classified.',
  },
  debug: {
    label: 'Debug',
    textbook: 'Debug / metadata',
    alloc: 'noalloc',
    nonVolatile: false,
    ram: false,
    description: 'Not loaded into target memory: debug info, comments, build attributes.',
  },
}

/** Bottom-to-top order of a classic (textbook) memory layout. */
export const TEXTBOOK_ORDER: SectionKind[] = [
  'vectors',
  'code',
  'rodata',
  'config',
  'eeprom',
  'other',
  'data',
  'bss',
  'noinit',
  'heap',
  'stack',
]

export const REGION_KIND_LABEL: Record<RegionKind, string> = {
  flash: 'Flash',
  rom: 'ROM',
  ram: 'RAM',
  eeprom: 'EEPROM',
  external: 'External',
  other: 'Memory',
}

export function defaultAlloc(kind: SectionKind): AllocType {
  return KIND_INFO[kind].alloc
}
