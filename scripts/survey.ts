/** Parse every sample and print a one-line health summary per file. */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { analyze, detectFormat, parseLinkMap } from '../src/core/index.ts'

const root = new URL('..', import.meta.url).pathname
const dir = join(root, 'samples')
const only = process.argv[2]
for (const group of readdirSync(dir)) {
  if (group.endsWith('.md')) continue
  for (const f of readdirSync(join(dir, group))) {
    if (!f.endsWith('.map')) continue
    const rel = `${group}/${f}`
    if (only && !rel.includes(only)) continue
    const text = readFileSync(join(dir, group, f), 'latin1')
    const det = detectFormat(text)[0]
    try {
      const t0 = performance.now()
      const map = parseLinkMap(text, f)
      const a = analyze(map)
      const ms = Math.round(performance.now() - t0)
      const regs = a.regions.filter((r) => r.used > 0).map((r) => `${r.region.name}=${r.used}${r.percent !== null ? `(${r.percent.toFixed(1)}%)` : ''}`).join(' ')
      const checks = a.checks.map((c) => (c.ok ? '✓' : `✗${c.label}:${c.reported}/${c.computed}`)).join(' ')
      console.log(`${rel}\n   ${map.format.id}${map.format.variant ? '/' + map.format.variant : ''} det=${det?.id}:${det?.confidence.toFixed(2)} secs=${map.sections.length} syms=${map.symbols.length} ${ms}ms text=${a.size.text} data=${a.size.data} bss=${a.size.bss} warn=${map.warnings.length}\n   ${regs}\n   ${checks}`)
    } catch (e) {
      console.log(`${rel}\n   ERROR det=${det?.id}:${det?.confidence.toFixed(2)} ${(e as Error).message.split('\n')[0]}`)
    }
  }
}
