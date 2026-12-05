#!/usr/bin/env node
/**
 * MapScope CLI — analyze a linker map from the terminal or CI.
 *
 *   node cli/mapscope.ts firmware.map                 summary table
 *   node cli/mapscope.ts firmware.map --sections      + every section
 *   node cli/mapscope.ts firmware.map --symbols 25    + 25 largest symbols
 *   node cli/mapscope.ts firmware.map --json          normalized model + analysis as JSON
 *   node cli/mapscope.ts firmware.map --detect        format detection scores only
 *   node cli/mapscope.ts firmware.map --format iar    force a parser
 *   node cli/mapscope.ts firmware.map --max RAM=90 --max FLASH=95   exit 2 when a region exceeds a usage %
 */
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { analyze, detectFormat, KIND_INFO, parseLinkMap, type FormatId, type LinkMap } from '../src/core/index.ts'

const argv = process.argv.slice(2)
const file = argv.find((a, i) => !a.startsWith('--') && !(i > 0 && ['--symbols', '--format', '--max'].includes(argv[i - 1])))
const flag = (f: string) => argv.includes(f)
const opt = (f: string) => {
  const i = argv.indexOf(f)
  return i >= 0 ? argv[i + 1] : undefined
}
const opts = (f: string) => argv.flatMap((a, i) => (a === f && argv[i + 1] ? [argv[i + 1]] : []))

if (!file || flag('--help')) {
  console.log('usage: node cli/mapscope.ts <file.map> [--sections] [--symbols N] [--json] [--detect] [--format ID] [--max REGION=PCT]')
  process.exit(file ? 0 : 1)
}

const text = readFileSync(file, 'utf8')

if (flag('--detect')) {
  for (const d of detectFormat(text)) console.log(`${d.confidence.toFixed(2)}  ${d.id.padEnd(12)} ${d.name}`)
  process.exit(0)
}

const t0 = performance.now()
const map: LinkMap = parseLinkMap(text, basename(file), { format: opt('--format') as FormatId | undefined })
const a = analyze(map)
const ms = performance.now() - t0

if (flag('--json')) {
  console.log(JSON.stringify({ map, analysis: a }, null, 2))
  process.exit(0)
}

const hex = (n: number | undefined) => (n === undefined ? '' : '0x' + Math.round(n).toString(16).toUpperCase().padStart(map.addressDigits, '0'))
const kb = (n: number) => (n >= 1024 ? `${(n / 1024).toFixed(1)} KB` : `${n} B`)
const unitOf = (space: string) => map.spaces.find((s) => s.id === space)
const sz = (n: number, space: string) => {
  const u = unitOf(space)
  return !u || u.unit === 'byte' ? kb(n) : `${n} ${u.unit}s`
}

console.log(`\n${map.source.name}  ·  ${map.format.name}${map.format.version ? ' ' + map.format.version : ''}  ·  ${map.target.archName ?? map.target.arch ?? 'unknown arch'}${map.target.device ? '  ·  ' + map.target.device : ''}`)
console.log(`${map.sections.length} sections, ${map.symbols.length} symbols, ${map.regions.length} regions  (parsed in ${ms.toFixed(0)} ms)\n`)

console.log('REGION'.padEnd(26) + 'ORIGIN'.padEnd(13) + 'USED'.padStart(12) + 'SIZE'.padStart(12) + '  USE%   KIND')
for (const u of a.regions) {
  const pct = u.percent === null ? '   —  ' : `${u.percent.toFixed(1).padStart(5)}%`
  console.log(
    u.region.name.slice(0, 25).padEnd(26) +
      hex(u.region.origin).padEnd(13) +
      sz(u.used, u.region.space).padStart(12) +
      (u.capacity ? sz(u.capacity, u.region.space) : '?').padStart(12) +
      '  ' + pct + '  ' + u.kind + (u.region.synthetic ? ' (derived)' : ''),
  )
}
console.log(`\ntext ${a.size.text}  data ${a.size.data}  bss ${a.size.bss}  →  ROM ${kb(a.size.rom)}, RAM ${kb(a.size.ram)}`)

if (a.checks.length) {
  console.log('\nTOOLCHAIN TOTALS')
  for (const c of a.checks) console.log(`  ${c.ok ? '✓' : '✗'} ${c.label}: reported ${c.reported}, computed ${c.computed} ${c.unit}`)
}

if (flag('--sections')) {
  console.log('\nSECTION'.padEnd(31) + 'ADDRESS'.padEnd(13) + 'SIZE'.padStart(10) + '  KIND      ALLOC    REGION')
  for (const s of map.sections) {
    console.log(
      s.name.slice(0, 29).padEnd(30) + hex(s.address).padEnd(13) + String(s.size).padStart(10) + '  ' + s.kind.padEnd(9) + ' ' + s.alloc.padEnd(8) + ' ' + (s.region ?? '') + (s.loadAddress !== undefined ? `  (load ${hex(s.loadAddress)} → ${s.loadRegion ?? '?'})` : ''),
    )
  }
}

const nsym = Number(opt('--symbols') ?? 0)
if (nsym > 0) {
  console.log(`\nLARGEST SYMBOLS`)
  const top = [...map.symbols].filter((s) => s.size).sort((x, y) => (y.size ?? 0) - (x.size ?? 0)).slice(0, nsym)
  for (const s of top) {
    const sec = s.section !== undefined ? map.sections[s.section] : undefined
    console.log(`  ${String(s.size).padStart(8)}  ${hex(s.address)}  ${(sec ? KIND_INFO[sec.kind].label : '').padEnd(16)} ${s.name}${s.object ? '  [' + basename(s.object.replace(/\\/g, '/')) + ']' : ''}`)
  }
}

if (map.warnings.length) {
  console.log('\nWARNINGS')
  for (const w of map.warnings) console.log('  • ' + w)
}

let exit = 0
for (const spec of opts('--max')) {
  const [name, pct] = spec.split('=')
  const u = a.regions.find((r) => r.region.name.toLowerCase() === name.toLowerCase())
  if (!u) {
    console.error(`--max: no region named ${name}`)
    exit = 2
  } else if (u.percent !== null && u.percent > Number(pct)) {
    console.error(`✗ ${u.region.name} is ${u.percent.toFixed(1)}% used (limit ${pct}%)`)
    exit = 2
  }
}
console.log('')
process.exit(exit)
