/**
 * Parser registry: format detection and the single entry point parseLinkMap().
 */
import { finalize } from './finalize.ts'
import { MapParseError, type FormatId, type LinkMap, type MapParser } from './model.ts'
import { armlinkParser } from './parsers/armlink.ts'
import { codewarriorParser } from './parsers/codewarrior.ts'
import { cosmicParser } from './parsers/cosmic.ts'
import { genericParser } from './parsers/generic.ts'
import { ghsParser } from './parsers/ghs.ts'
import { gnuLdParser } from './parsers/gnu-ld.ts'
import { iarXlinkParser } from './parsers/iar-xlink.ts'
import { iarParser } from './parsers/iar.ts'
import { lldParser } from './parsers/lld.ts'
import { mplinkParser } from './parsers/mplink.ts'
import { renesasParser } from './parsers/renesas.ts'
import { sdccParser } from './parsers/sdcc.ts'
import { taskingParser } from './parsers/tasking.ts'
import { tiParser } from './parsers/ti.ts'
import { xc8Parser } from './parsers/xc8.ts'
import { detectSample, splitLines } from './util.ts'

/** All specific parsers (the generic fallback is not listed: it is used only when nothing else matches). */
export const PARSERS: readonly MapParser[] = [
  gnuLdParser,
  lldParser,
  armlinkParser,
  iarParser,
  iarXlinkParser,
  tiParser,
  xc8Parser,
  mplinkParser,
  sdccParser,
  renesasParser,
  taskingParser,
  codewarriorParser,
  cosmicParser,
  ghsParser,
]

/** Minimum confidence for a specific parser to be chosen automatically. */
export const DETECT_THRESHOLD = 0.35

export interface Detection {
  id: FormatId
  name: string
  confidence: number
}

export function getParser(id: FormatId): MapParser | undefined {
  if (id === 'generic') return genericParser
  return PARSERS.find((p) => p.id === id)
}

/** Score every parser on the head of the file; best first. Never throws. */
export function detectFormat(text: string): Detection[] {
  const sample = detectSample(text.replace(/^﻿/, ''))
  const out: Detection[] = []
  for (const p of PARSERS) {
    let c = 0
    try {
      c = p.detect(sample)
    } catch {
      c = 0
    }
    if (!Number.isFinite(c)) c = 0
    out.push({ id: p.id, name: p.name, confidence: Math.max(0, Math.min(1, c)) })
  }
  return out.sort((a, b) => b.confidence - a.confidence)
}

export interface ParseOptions {
  /** Force a format instead of auto-detecting. */
  format?: FormatId
  progress?: (fraction: number) => void
}

/**
 * Parse a linker map of any supported format into a normalized LinkMap.
 * Auto-detects the format; if the best parser fails, tries the runner-up, then
 * the generic heuristic parser. Throws MapParseError only when nothing works.
 */
export function parseLinkMap(text: string, fileName = 'linker.map', options: ParseOptions = {}): LinkMap {
  const clean = text.replace(/^﻿/, '')
  if (!clean.trim()) throw new MapParseError('The file is empty.')

  const source = { name: fileName, bytes: text.length, lines: 0 }
  const ctx = { fileName, progress: options.progress }

  const candidates: Array<{ parser: MapParser; confidence: number }> = []
  if (options.format) {
    const p = getParser(options.format)
    if (!p) throw new MapParseError(`Unknown format "${options.format}".`)
    candidates.push({ parser: p, confidence: 1 })
  } else {
    for (const d of detectFormat(clean)) {
      if (d.confidence < DETECT_THRESHOLD) break
      const p = getParser(d.id)
      if (p) candidates.push({ parser: p, confidence: d.confidence })
      if (candidates.length === 2) break
    }
    candidates.push({ parser: genericParser, confidence: 0.1 })
  }

  const errors: string[] = []
  for (const { parser, confidence } of candidates) {
    try {
      const parsed = parser.parse(clean, ctx)
      if (!parsed.sections.length && !parsed.symbols.length && !parsed.regions.length) {
        errors.push(`${parser.name}: no sections, symbols or regions found`)
        continue
      }
      parsed.format = { ...parsed.format, confidence: parsed.format.confidence || confidence }
      if (errors.length && parser.id !== candidates[0].parser.id) {
        parsed.warnings = [...(parsed.warnings ?? []), `Fell back to ${parser.name} after: ${errors.join('; ')}`]
      }
      source.lines = splitLines(clean).length
      return finalize(parsed, source)
    } catch (e) {
      errors.push(`${parser.name}: ${e instanceof Error ? e.message : String(e)}`)
      if (options.format) break
    }
  }
  throw new MapParseError(
    'This does not look like a linker map that MapScope understands.\n' + errors.map((e) => '• ' + e).join('\n'),
  )
}
