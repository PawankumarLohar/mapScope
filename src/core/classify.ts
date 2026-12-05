/**
 * Toolchain-neutral classification of sections and regions by NAME conventions.
 *
 * Parsers should set `kind` themselves whenever their format states it
 * (armlink Type/Attr columns, IAR "Kind", TI attributes, XC8 classes, Renesas
 * P/C/D/B prefixes, …). classifySectionName() is the fallback for names that
 * follow the common ELF / GNU conventions shared by most toolchains.
 */
import type { AllocType, RegionKind, SectionKind } from './model.ts'

interface Rule {
  kind: SectionKind
  re: RegExp
}

/**
 * Ordered rules: first match wins. Names are matched case-insensitively against
 * the full section name (leading dot included).
 */
const RULES: Rule[] = [
  /* Non-allocated metadata — check first so ".debug_*" never reads as data. */
  {
    kind: 'debug',
    re: /^\.(z?debug|stab|comment|gnu\.attributes|arm\.attributes|riscv\.attributes|xtensa\.info|mdebug|pdr|gnu_debuglink|gnu_debugaltlink|symtab|strtab|shstrtab|line$|ident|gcc\.command\.line|note\.gnu\.gold|llvm_addrsig|llvm\.|gnu\.build\.attributes|reginfo|gptab|MIPS\.abiflags|debug_)/i,
  },
  { kind: 'debug', re: /^(debug_|\.debug|DEBUG$|\.[\w.]*\.attributes$|\.[\w]+\.attributes\b)/i },

  /* HI-TECH / XC8 style psect names: <base><CLASS>, e.g. bssBANK0, dataCOMMON, cstackBANK1, nvBANK0, idataBANK0 (case-sensitive). */
  { kind: 'stack', re: /^cstack[A-Z]/ },
  { kind: 'noinit', re: /^nv[A-Z]/ },
  { kind: 'bss', re: /^bss[A-Z]/ },
  { kind: 'rodata', re: /^idata[A-Z]/ },
  { kind: 'data', re: /^data[A-Z]/ },

  /* Heap + stack (before data/bss because names like ".bss.heap" exist). */
  { kind: 'stack', re: /(^|[._$])(c?stack|rstack|co_stack|stack_dummy|stacks?)([._$\d]|$)|^ARM_LIB_STACK|^\.?stack|_stack$|^\$stack/i },
  { kind: 'heap', re: /(^|[._$])(heap|sysmem|user_heap(_stack)?|os_heap)([._$\d]|$)|^ARM_LIB_HEAP|^HEAP|^\.heap/i },

  /* Vector tables. */
  {
    kind: 'vectors',
    re: /^\.?(isr_vectors?|vectors?|vector_table|vectortable|int_?vecs?|interrupt_vectors?|exception_vectors?|reset(_?vec(tor)?s?)?|resetvec|ivt|aivt|ivec|vect|exceptvect|resetvect|fixedvect|intvect)([._$\d]|$)/i,
  },
  { kind: 'vectors', re: /^(RESET|INTVEC|\.intvec|__interrupt_vector|\.iram0\.vectors|\.vectors)/i },

  /* Configuration words, fuses, option bytes, boot headers. */
  {
    kind: 'config',
    re: /^\.?(config(_|$|\.|[0-9a-f]{4,})|configbits|cfgmem|fuses?|lock(bits)?$|signature|user_signatures|flash_?config|flashconfig|cfmconfig|option_?bytes?|optbyte|ofs\d*|idloc|boot_hdr|security|nvm_?config|devcfg)/i,
  },

  /* EEPROM. */
  { kind: 'eeprom', re: /^\.?(eeprom|eedata|ee_?data|eeprom_data|edata_eeprom)([._$\d]|$)/i },

  /* No-init / persistent RAM. */
  {
    kind: 'noinit',
    re: /^(\.|__|[a-z]+_)?(no_?init|noinit|pbss|persist(ent)?|uninit(ialized)?|ram_noinit|rtc_noinit|retained|retention|bkp_?ram|backup_?ram|nv(BANK|COMMON|RAM)?)([._$\d]|$)/i,
  },

  /* Zero-initialized. */
  {
    kind: 'bss',
    re: /^\.?(s?bss|[nxy]bss|tbss|zbss|ebss|sbss2|dram\d?\.bss|ext_ram\.bss|psram\.bss|iram\d?\.bss|rtc\.bss|common|scommon|far(_bss)?|lcomm|zerodata|zero_?init|cio|args)([._$\d]|$)|\.bss$|^\.bss|^COMMON$|^ZI$/i,
  },

  /* Read-only data (before code/data: ".rodata" must not hit a "data" rule). */
  {
    kind: 'rodata',
    re: /^\.?(rodata|srodata|rdata|const|econst|cinit|dinit|pinit|binit|switch|init_array|fini_array|preinit_array|ctors|dtors|eh_frame(_hdr)?|gcc_except_table|arm\.(exidx|extab)|copy_?table|zero_?table|init_?table|data_init|idata_init|romdata|strings|mediumconst|smallconst|stringtext|flash\.rodata|flash\.appdesc|flash\.tdata|dram\d?\.rodata|sdata2|rodata1|tdata_init|note\.gnu\.build-id|gnu\.linkonce\.r|ovly|progmem)([._$\d]|$)/i,
  },
  { kind: 'rodata', re: /^\.ARM\.(exidx|extab)|^Region\$\$Table|^\.constdata|^CONST$|^\.rodata/i },

  /* Code. */
  {
    kind: 'code',
    re: /^\.?(text|init|fini|plt|iplt|glue_7t?|vfp11_veneer|v4_bx|ramfunc|ramcode|fastcode|code|startup|boot|iram\d?\.text|flash\.text|rtc\.text|itcm(_text)?|sram_text|gnu\.linkonce\.t|veneers?|textf|maintext|init_code|cinit_code|intentry|intcode(lo)?|powerup|functab|jmp_tab|reset_code|isr_code|trampolines|text\d+)([._$\d]|$)/i,
  },
  { kind: 'code', re: /^(CODE|\.text|text|\$code)/i },

  /* Initialized data. */
  {
    kind: 'data',
    re: /^\.?(data|sdata|tdata|ndata|[xyp]data|fardata|neardata|ramdata|rwdata|data1|fastdata|dtcm_data|sram_data|dram\d?\.data|iram\d?\.data|rtc\.data|got|got\.plt|ccmram|data_ccmram|data[A-Z])([._$\d]|$)|^\.data|\.data$/i,
  },
]

/** Classify a section (or input section) by its name. Returns "other" when nothing matches. */
export function classifySectionName(name: string): SectionKind {
  const n = name.trim()
  if (!n) return 'other'
  for (const r of RULES) if (r.re.test(n)) return r.kind
  return 'other'
}

/**
 * Classify from a free-text attribute/type string as printed by many linkers
 * ("Code RO", "Data RW", "Zero RW", "ro code", "const", "rw data", "zero",
 * "uninit", "UNINITIALIZED", "NOLOAD"). Returns undefined when inconclusive.
 */
export function classifyAttributes(attributes: string | undefined): SectionKind | undefined {
  if (!attributes) return undefined
  const a = attributes.toLowerCase()
  if (/\bveneer\b/.test(a)) return 'code'
  if (/\bro\s*code\b|\bcode\b/.test(a)) return 'code'
  if (/\buninit/.test(a) || /\bno[_ -]?init\b/.test(a)) return 'noinit'
  if (/\bzero\b|\bzi\b|\bbss\b/.test(a)) return 'bss'
  if (/\bconst\b|\bro\s*data\b|\bdata\s+ro\b|\brodata\b/.test(a)) return 'rodata'
  if (/\brw\s*data\b|\bdata\s+rw\b|\binited\b|\bdata\b/.test(a)) return 'data'
  return undefined
}

/** Combine attribute and name evidence. Attributes win when conclusive. */
export function classifySection(name: string, attributes?: string): SectionKind {
  const byName = classifySectionName(name)
  const byAttr = classifyAttributes(attributes)
  if (!byAttr) return byName
  /* A more specific name-based kind beats a generic attribute kind:
   * "STACK" with attribute "Zero RW" is stack, ".isr_vector" with "Data RO" is vectors. */
  if (byName === 'stack' || byName === 'heap' || byName === 'vectors' || byName === 'noinit' || byName === 'config' || byName === 'eeprom') return byName
  return byAttr
}

/** Infer a region kind from its name and attribute string. Returns undefined when inconclusive. */
export function classifyRegion(name: string, attributes?: string): RegionKind | undefined {
  const n = name.toLowerCase()
  if (/eeprom|eedata|\bee\b|data_?flash|dflash/.test(n)) return 'eeprom'
  if (/sdram|psram|ext(ernal)?_?ram|hyperram|qspi|ospi|xspi|fmc|fsmc|emc|ext_?mem/.test(n)) return 'external'
  if (/(?<!prog)ram|dtcm|itcm|ccm|ocm|tcm|bss|heap|stack|data|zero_?page|udata|gpr|bank|common|dseg|iseg|xseg|bseg|scratch/.test(n)) return 'ram'
  if (/flash|irom|prog|code|text|nvm|otp|boot|cseg|pflash|app|firmware|rom/.test(n)) return n.includes('flash') || n.includes('nvm') || n.includes('pflash') ? 'flash' : n.includes('rom') ? 'rom' : 'flash'
  if (attributes) {
    const a = attributes.toLowerCase().replace(/[^rwx!]/g, '')
    const negated = attributes.includes('!')
    if (!negated) {
      if (a.includes('w')) return 'ram'
      if (a.includes('x') || a === 'r') return 'flash'
    }
  }
  return undefined
}

/** Default alloc for a kind (kept here too so parsers need only one import). */
export function allocForKind(kind: SectionKind): AllocType {
  switch (kind) {
    case 'bss':
    case 'noinit':
    case 'heap':
    case 'stack':
      return 'nobits'
    case 'debug':
      return 'noalloc'
    default:
      return 'load'
  }
}
