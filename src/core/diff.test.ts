import { describe, expect, it } from 'vitest'
import { analyze } from './analyze.ts'
import { diffMaps } from './diff.ts'
import { finalize } from './finalize.ts'
import type { ParsedMap } from './model.ts'

const SRC = { name: 't.map', bytes: 0, lines: 0 }

function build(opts: { textSize: number; extraSymbol?: boolean; dropBss?: boolean }): ParsedMap {
  return {
    format: { id: 'gnu-ld', name: 'GNU ld', confidence: 1 },
    regions: [
      { name: 'FLASH', space: 'mem', origin: 0x0, length: 0x10000 },
      { name: 'RAM', space: 'mem', origin: 0x20000000, length: 0x1000 },
    ],
    sections: [
      {
        name: '.text',
        space: 'mem',
        address: 0,
        size: opts.textSize,
        contributions: [{ name: '.text', address: 0, size: opts.textSize, object: 'main.o' }],
      },
      ...(opts.dropBss
        ? []
        : [{ name: '.bss', space: 'mem', address: 0x20000000, size: 0x80, contributions: [{ name: '.bss', address: 0x20000000, size: 0x80, object: 'buf.o' }] }]),
    ],
    symbols: [
      { name: 'main', address: 0, size: 0x40 },
      ...(opts.extraSymbol ? [{ name: 'newfn', address: 0x40, size: 0x20 }] : []),
      { name: 'counter', address: 0x20000000, size: 4, binding: 'local' as const, object: 'a.o' },
    ],
  }
}

function load(p: ParsedMap) {
  const map = finalize(p, SRC)
  return { map, analysis: analyze(map) }
}

describe('diffMaps', () => {
  it('reports nothing for identical builds', () => {
    const a = load(build({ textSize: 0x100 }))
    const b = load(build({ textSize: 0x100 }))
    const d = diffMaps(a.map, a.analysis, b.map, b.analysis)
    expect(d.sections.every((e) => e.status === 'same' && e.delta === 0)).toBe(true)
    expect(d.symbols.every((e) => e.status === 'same')).toBe(true)
    expect(d.regions.every((r) => r.delta === 0)).toBe(true)
  })

  it('finds grown, added and removed items', () => {
    const before = load(build({ textSize: 0x100 }))
    const after = load(build({ textSize: 0x180, extraSymbol: true, dropBss: true }))
    const d = diffMaps(before.map, before.analysis, after.map, after.analysis)
    const text = d.sections.find((e) => e.name === '.text')!
    expect(text).toMatchObject({ before: 0x100, after: 0x180, delta: 0x80, status: 'changed' })
    expect(d.sections.find((e) => e.name === '.bss')).toMatchObject({ before: 0x80, after: null, delta: -0x80, status: 'removed' })
    expect(d.symbols.find((e) => e.name === 'newfn')).toMatchObject({ before: null, after: 0x20, status: 'added' })
    expect(d.regions.find((r) => r.name === 'FLASH')!.delta).toBe(0x80)
    expect(d.regions.find((r) => r.name === 'RAM')!.delta).toBe(-0x80)
    expect(d.size.after.text - d.size.before.text).toBe(0x80)
    // sorted by |delta|
    expect(Math.abs(d.sections[0].delta)).toBeGreaterThanOrEqual(Math.abs(d.sections[1].delta))
    expect(d.modules.find((m) => m.name === 'buf.o')?.status).toBe('removed')
  })
})
