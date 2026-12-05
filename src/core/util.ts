/**
 * Small, dependency-free helpers shared by all parsers.
 * Everything here is pure and safe to run in a Web Worker or in Node.
 */

/** Split text into lines, accepting \r\n, \n and lone \r line endings. */
export function splitLines(text: string): string[] {
  return text.split(/\r\n|\n|\r/)
}

/** First `max` characters of a file — what detect() functions receive. */
export const DETECT_SAMPLE_CHARS = 256 * 1024

export function detectSample(text: string): string {
  return text.length > DETECT_SAMPLE_CHARS ? text.slice(0, DETECT_SAMPLE_CHARS) : text
}

/**
 * Parse a hexadecimal number written as "0x1F", "0X1f", "1F", "1Fh", "1FH",
 * "$1F", or with digit separators ("0x0800'0000", "0x0800_0000").
 * Returns NaN when the text is not a hexadecimal number.
 */
export function parseHex(text: string): number {
  let s = text.trim().replace(/['_]/g, '')
  if (/^0x/i.test(s)) s = s.slice(2)
  else if (s.startsWith('$')) s = s.slice(1)
  if (/[hH]$/.test(s)) s = s.slice(0, -1)
  if (!/^[0-9a-fA-F]+$/.test(s)) return NaN
  return s.length <= 13 ? parseInt(s, 16) : Number(BigInt('0x' + s))
}

/**
 * Parse a decimal number that may use digit separators: "12'345", "12,345", "12 345", "12_345".
 * Returns NaN when the text is not a decimal number.
 */
export function parseDec(text: string): number {
  const s = text.trim().replace(/['_,\s]/g, '')
  if (!/^[+-]?\d+$/.test(s)) return NaN
  return parseInt(s, 10)
}

/**
 * Parse a number in any common map notation: "0x…" hex, "…h"/"…H" hex suffix,
 * "$…" hex, otherwise decimal (separators allowed). Returns NaN on failure.
 */
export function parseNum(text: string): number {
  const s = text.trim()
  if (/^0x[0-9a-f'_]+$/i.test(s) || /^\$[0-9a-f]+$/i.test(s) || /^[0-9][0-9a-f'_]*h$/i.test(s)) return parseHex(s)
  return parseDec(s)
}

/** Number of hex digits needed to print every address up to `max` (4, 6, 8 or 16). */
export function addressDigitsFor(max: number): number {
  if (max <= 0xffff) return 4
  if (max <= 0xffffff) return 6
  if (max <= 0xffffffff) return 8
  return 16
}

/** Last path component of a Unix or Windows path. */
export function baseName(path: string): string {
  const p = path.trim().replace(/[\\/]+$/, '')
  const i = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'))
  return i >= 0 ? p.slice(i + 1) : p
}

export interface ObjectRef {
  /** Object file (member name for archive members, else the path as written). */
  object: string
  /** Archive/library path when the object is an archive member. */
  library?: string
}

/**
 * Split an object reference into object + library. Understands:
 *   "path/libfoo.a(bar.o)"            GNU / lld / armlink ("mc_w.l(memcpya.o)")
 *   "path/libfoo.a(bar.o):(.text)"    lld (section suffix is dropped)
 *   "rtsv7M4_T_le_eabi.lib : memcpy_t2.asm.obj (.text)"   TI
 *   "dl7M_tln.a: [2]" / "main.o [1]"   IAR (bracket index is dropped)
 *   "plain/path/main.o"
 * The returned object keeps the path as written (no basename) so it stays unique.
 */
export function splitObjectRef(ref: string): ObjectRef {
  let s = ref.trim()
  /* lld: drop trailing ":(.section)" */
  s = s.replace(/:\((?:[^()]|\([^()]*\))*\)\s*$/, '').trim()
  /* IAR: drop trailing " [n]" library index */
  s = s.replace(/\s+\[\d+\]\s*$/, '').trim()
  /* TI: "lib.lib : member.obj (.text)" */
  const ti = s.match(/^(.+?\.(?:lib|a))\s*:\s*(.+?)(?:\s+\(.*\))?$/i)
  if (ti) return { object: ti[2].trim(), library: ti[1].trim() }
  /* GNU/armlink: "lib.a(member.o)" — the LAST parenthesised group is the member */
  const m = s.match(/^(.*?)\(([^()]+)\)\s*$/)
  if (m && m[1].trim() && !/\s$/.test(m[1]) && /\.(a|lib|l|lb|rlib|arm|so)$|lib[^\\/]*$/i.test(m[1].trim())) {
    return { object: m[2].trim(), library: m[1].trim() }
  }
  return { object: s }
}

/** True when `name` looks like a linker-defined symbol (heuristic, used only when the parser can't tell). */
export function looksLinkerGenerated(name: string): boolean {
  return (
    /\$\$/.test(name) ||
    /^_{0,2}(s|e)(text|data|bss|rodata|stack|heap|idata|isr_vector)$/i.test(name) ||
    /^_{1,2}(bss|data|text|rodata|heap|stack|end|init_array|fini_array|preinit_array|exidx|ram|rom|flash)_(start|end)_*$/i.test(name) ||
    /^_{0,2}(end|_end|estack|StackTop|StackLimit|HeapBase|HeapLimit|stack|stack_top|heap_start|heap_end|bss_start__|bss_end__|_bss_start|_bss_end|edata|etext)$/i.test(name) ||
    /^(Image|Load)\$\$/.test(name) ||
    /^_?_?[Ll]inker\$\$/.test(name)
  )
}

/** Collects warnings, collapsing repeats so a broken file can't produce 100k messages. */
export class WarningSink {
  private counts = new Map<string, number>()
  private order: string[] = []
  private readonly max: number
  constructor(max = 50) {
    this.max = max
  }
  add(message: string): void {
    const n = this.counts.get(message)
    if (n !== undefined) {
      this.counts.set(message, n + 1)
      return
    }
    if (this.order.length >= this.max) return
    this.counts.set(message, 1)
    this.order.push(message)
  }
  list(): string[] {
    return this.order.map((m) => {
      const n = this.counts.get(m) ?? 1
      return n > 1 ? `${m} (×${n})` : m
    })
  }
}
