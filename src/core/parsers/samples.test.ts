/**
 * Every bundled real-world sample must be detected as its own format, parse
 * without falling back, and reproduce every total the toolchain printed.
 * Golden values below come from the toolchains themselves (usage reports,
 * --print-memory-usage published next to the fixtures, size summaries).
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { analyze } from '../analyze.ts'
import type { FormatId, LinkMap } from '../model.ts'
import { detectFormat, parseLinkMap } from '../registry.ts'

const ROOT = join(import.meta.dirname, '../../..')
const SAMPLES = join(ROOT, 'samples')
const EXPECTED: Record<string, FormatId> = {
  'gnu-ld': 'gnu-ld',
  'microchip-gnu': 'gnu-ld',
  lld: 'lld',
  armlink: 'armlink',
  iar: 'iar',
  ti: 'ti',
  xc8: 'xc8',
  sdcc: 'sdcc',
  codewarrior: 'codewarrior',
}

const files = readdirSync(SAMPLES)
  .filter((d) => d in EXPECTED)
  .flatMap((d) => readdirSync(join(SAMPLES, d)).filter((f) => f.endsWith('.map')).map((f) => ({ dir: d, file: f, path: join(SAMPLES, d, f) })))

const cache = new Map<string, LinkMap>()
function load(rel: string): LinkMap {
  let m = cache.get(rel)
  if (!m) {
    m = parseLinkMap(readFileSync(join(SAMPLES, rel), 'latin1'), rel)
    cache.set(rel, m)
  }
  return m
}
function used(rel: string, region: string): number | undefined {
  return analyze(load(rel)).regions.find((r) => r.region.name === region)?.used
}

describe('bundled samples', () => {
  it('covers every sample folder', () => {
    expect(files.length).toBeGreaterThanOrEqual(39)
  })

  describe.each(files)('$dir/$file', ({ dir, file }) => {
    const rel = `${dir}/${file}`
    it('is detected as its own format', () => {
      const best = detectFormat(readFileSync(join(SAMPLES, rel), 'latin1'))[0]
      expect(best.id).toBe(EXPECTED[dir])
      expect(best.confidence).toBeGreaterThanOrEqual(0.9)
    })
    it('parses without fallback and passes every toolchain check', () => {
      const map = load(rel)
      expect(map.format.id).toBe(EXPECTED[dir])
      expect(map.sections.length).toBeGreaterThan(0)
      expect(map.warnings.some((w) => w.startsWith('Fell back'))).toBe(false)
      const a = analyze(map)
      const failed = a.checks.filter((c) => !c.ok).map((c) => `${c.label}: reported ${c.reported}, computed ${c.computed}`)
      expect(failed).toEqual([])
      expect(a.size.rom + a.size.ram).toBeGreaterThan(0)
    })
  })
})

describe('golden values', () => {
  it('GNU ld STM32F407: FLASH matches --print-memory-usage (2760 B)', () => {
    expect(used('gnu-ld/stm32f407-blinky-gnu-ld-2.47.map', 'FLASH')).toBe(2760)
    expect(used('gnu-ld/stm32f407-blinky-gnu-ld-2.47.map', 'CCMRAM')).toBe(4096)
  })
  it('LLVM lld STM32F407: ROM matches --print-memory-usage (2768 B)', () => {
    const map = load('lld/stm32f407-blinky-lld-23.map')
    const rom = analyze(map).regions.find((r) => r.region.origin === 0x08000000)
    expect(rom?.used).toBe(2768)
    expect(map.symbols.find((s) => s.name === 'g_pfnVectors')?.size).toBe(0xdc)
  })
  it('AVR ATmega328P: device sizes replace the generic linker-script limits', () => {
    const map = load('gnu-ld/atmega328p-xmini-asf-avr-gcc-4.8.1.map')
    expect(map.target.device).toBe('ATmega328P')
    const text = map.regions.find((r) => r.name === 'text')!
    expect(text.length).toBe(32 * 1024)
    expect(map.regions.find((r) => r.name === 'data')).toMatchObject({ origin: 0x800100, length: 2048 })
  })
  it('XC16 dsPIC33: program memory in PC units, data in bytes, both match the usage report', () => {
    const map = load('microchip-gnu/xc16-v1.24-dspic33ep256gm306-ev15-ecu.map')
    expect(map.spaces.map((s) => s.id)).toEqual(['program', 'data'])
    expect(used('microchip-gnu/xc16-v1.24-dspic33ep256gm306-ev15-ecu.map', 'program')).toBe(20924)
    expect(used('microchip-gnu/xc16-v1.24-dspic33ep256gm306-ev15-ecu.map', 'data')).toBe(4264)
    expect(map.target.device).toBe('dsPIC33EP256GM306')
  })
  it('XC32 PIC32MX: one-column-shifted map; kseg0 program memory = 40216 B', () => {
    expect(used('microchip-gnu/xc32-v1.43b-pic32mx370f512l-basys-user-demo.map', 'kseg0_program_mem')).toBe(40216)
  })
  it('armlink: execution regions, compressed RW image and totals', () => {
    const map = load('armlink/stm32-contiki-armlink-5.03.map')
    const a = analyze(map)
    expect(a.checks.find((c) => c.key === 'armlink.rom')).toMatchObject({ reported: 15212, ok: true })
    const rw = map.sections.find((s) => s.name === 'RW_IRAM1')!
    expect(rw.loadSize).toBe(0xe8)
    expect(map.regions.find((r) => r.name === 'LR_IROM1')).toMatchObject({ origin: 0x08000000, length: 0x20000 })
  })
  it('IAR ILINK: read-only code/data and read-write totals', () => {
    const a = analyze(load('iar/stm32h7-ws2812b-iar-9.10.map'))
    expect(a.checks.find((c) => c.key === 'iar.rocode')).toMatchObject({ reported: 17870, ok: true })
    expect(a.checks.find((c) => c.key === 'iar.rwdata')).toMatchObject({ reported: 1478, ok: true })
  })
  it('TI C2000: word-addressed PAGE 0 / PAGE 1 spaces', () => {
    const map = load('ti/c2000-praqma-demo.map')
    expect(map.spaces.map((s) => [s.id, s.unit])).toEqual([
      ['page0', 'word'],
      ['page1', 'word'],
    ])
    expect(used('ti/c2000-praqma-demo.map', 'RAML0_L3')).toBe(0x1a8f)
  })
  it('XC8 PIC16F877A: program memory in 14-bit words', () => {
    const map = load('xc8/pic16f877a-flexlcd-demo-xc8-3.10.map')
    expect(map.spaces.find((s) => s.id === 'program')).toMatchObject({ unit: 'word', bitsPerUnit: 14 })
    expect(map.regions.find((r) => r.name === 'Program')).toMatchObject({ origin: 0, length: 0x2000 })
    expect(map.target.device).toBe('PIC16F877A')
  })
  it('CodeWarrior HCS12: section-type summary', () => {
    const a = analyze(load('codewarrior/hcs12-freertos-small-softec.map'))
    expect(a.checks.find((c) => c.key === 'cw.ro')).toMatchObject({ reported: 5207, ok: true })
  })
})

describe('robustness', () => {
  it('never throws from detection and rejects non-maps', () => {
    for (const t of ['', 'hello world', '\u0000\u0001binary', 'a'.repeat(10000)]) expect(() => detectFormat(t)).not.toThrow()
    expect(() => parseLinkMap('just some text\nwith no table\n', 'x.map')).toThrow()
  })
  it('reads an unknown tabular map with the generic reader', () => {
    const text = ['Some linker v1.0', '', 'Section        Address      Size', '.text          0x00001000   0x00000400', '.data          0x20000000   0x00000010', '.bss           0x20000010   0x00000100', ''].join('\n')
    const map = parseLinkMap(text, 'odd.map')
    expect(map.format.id).toBe('generic')
    expect(map.sections.map((s) => [s.name, s.kind])).toEqual([
      ['.text', 'code'],
      ['.data', 'data'],
      ['.bss', 'bss'],
    ])
  })
})
