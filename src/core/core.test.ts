import { describe, expect, it } from 'vitest'
import { analyze } from './analyze.ts'
import { classifyRegion, classifySectionName } from './classify.ts'
import { finalize } from './finalize.ts'
import type { ParsedMap } from './model.ts'
import { parseHex, parseNum, splitObjectRef } from './util.ts'

const SRC = { name: 't.map', bytes: 0, lines: 0 }

function mcuMap(): ParsedMap {
  return {
    format: { id: 'gnu-ld', name: 'GNU ld', confidence: 1 },
    regions: [
      { name: 'FLASH', space: 'mem', origin: 0x08000000, length: 0x10000, attributes: 'rx' },
      { name: 'RAM', space: 'mem', origin: 0x20000000, length: 0x5000, attributes: 'xrw' },
    ],
    sections: [
      { name: '.isr_vector', space: 'mem', address: 0x08000000, size: 0x100, contributions: [] },
      {
        name: '.text',
        space: 'mem',
        address: 0x08000100,
        size: 0x400,
        contributions: [
          { name: '.text.main', address: 0x08000100, size: 0x200, object: 'main.o' },
          { name: '*fill*', address: 0x08000300, size: 0x4, fill: true },
          { name: '.text.memcpy', address: 0x08000304, size: 0xfc, object: 'memcpy.o', library: 'libc.a' },
          { name: '.rodata.str', address: 0x08000400, size: 0x100, object: 'main.o', kind: 'rodata' },
        ],
      },
      { name: '.data', space: 'mem', address: 0x20000000, size: 0x40, loadAddress: 0x08000500, contributions: [{ name: '.data.x', address: 0x20000000, size: 0x40, object: 'main.o' }] },
      { name: '.bss', space: 'mem', address: 0x20000040, size: 0x100, contributions: [{ name: '.bss.buf', address: 0x20000040, size: 0x100, object: 'main.o' }] },
      { name: '._user_heap_stack', space: 'mem', address: 0x20000140, size: 0x600, contributions: [] },
      { name: '.debug_info', space: 'mem', address: 0, size: 0x9999, contributions: [] },
    ],
    symbols: [
      { name: 'main', address: 0x08000100 },
      { name: 'helper', address: 0x08000180 },
      { name: 'memcpy', address: 0x08000304 },
      { name: 'x', address: 0x20000000 },
      { name: 'x_alias', address: 0x20000000 },
      { name: 'buf', address: 0x20000040, size: 0x100 },
      { name: '_estack', address: 0x20005000, linkerGenerated: true },
    ],
    reportedTotals: [
      { key: 't.text', label: 'text', value: 0x500, unit: 'bytes', query: { kinds: ['vectors', 'code', 'rodata'] } },
      { key: 't.flash', label: 'FLASH used', value: 0x540, unit: 'bytes', query: { region: 'FLASH' } },
      { key: 't.bad', label: 'deliberately wrong', value: 1, unit: 'bytes', query: { kinds: ['bss'] } },
    ],
  }
}

describe('classify', () => {
  it.each([
    ['.isr_vector', 'vectors'],
    ['.text', 'code'],
    ['.text.main', 'code'],
    ['.rodata', 'rodata'],
    ['.ARM.exidx', 'rodata'],
    ['.init_array', 'rodata'],
    ['.data', 'data'],
    ['.bss', 'bss'],
    ['COMMON', 'bss'],
    ['.noinit', 'noinit'],
    ['._user_heap_stack', 'stack'],
    ['.heap', 'heap'],
    ['.stack', 'stack'],
    ['CSTACK', 'stack'],
    ['HEAP', 'heap'],
    ['ARM_LIB_STACK', 'stack'],
    ['.sysmem', 'heap'],
    ['.cinit', 'rodata'],
    ['.debug_info', 'debug'],
    ['.comment', 'debug'],
    ['.ARM.attributes', 'debug'],
    ['bssBANK0', 'bss'],
    ['dataCOMMON', 'data'],
    ['cstackCOMMON', 'stack'],
    ['nvBANK1', 'noinit'],
    ['idataBANK0', 'rodata'],
    ['.iram0.text', 'code'],
    ['.dram0.bss', 'bss'],
    ['.flash.rodata', 'rodata'],
    ['.eeprom', 'eeprom'],
    ['.config_BFC02FF0', 'config'],
    ['.progmem.data', 'rodata'],
    ['.cio', 'bss'],
    ['mystery', 'other'],
  ])('%s → %s', (name, kind) => {
    expect(classifySectionName(name)).toBe(kind)
  })

  it('regions', () => {
    expect(classifyRegion('FLASH')).toBe('flash')
    expect(classifyRegion('RAM_D2')).toBe('ram')
    expect(classifyRegion('ITCMRAM', 'xrw')).toBe('ram')
    expect(classifyRegion('m_text', 'RX')).toBe('flash')
    expect(classifyRegion('foo', 'rw')).toBe('ram')
    expect(classifyRegion('foo', 'rx')).toBe('flash')
  })
})

describe('util', () => {
  it('numbers', () => {
    expect(parseHex('0x1F')).toBe(31)
    expect(parseHex('1Fh')).toBe(31)
    expect(parseHex("0x0800'0000")).toBe(0x08000000)
    expect(parseNum("12'345")).toBe(12345)
    expect(parseNum('0FFh')).toBe(255)
    expect(parseNum('0x10')).toBe(16)
    expect(Number.isNaN(parseHex('xyz'))).toBe(true)
  })
  it('object refs', () => {
    expect(splitObjectRef('C:/gcc/lib/libc_nano.a(libc_a-memset.o)')).toEqual({ object: 'libc_a-memset.o', library: 'C:/gcc/lib/libc_nano.a' })
    expect(splitObjectRef('mc_w.l(memcpya.o)')).toEqual({ object: 'memcpya.o', library: 'mc_w.l' })
    expect(splitObjectRef('build/main.o:(.text.main)')).toEqual({ object: 'build/main.o' })
    expect(splitObjectRef('rtsv7M4_T_le_eabi.lib : memcpy_t2.asm.obj (.text)')).toEqual({ object: 'memcpy_t2.asm.obj', library: 'rtsv7M4_T_le_eabi.lib' })
    expect(splitObjectRef('C:/Program Files (x86)/proj/main.o')).toEqual({ object: 'C:/Program Files (x86)/proj/main.o' })
    expect(splitObjectRef('main.o [1]')).toEqual({ object: 'main.o' })
  })
})

describe('finalize + analyze', () => {
  const map = finalize(mcuMap(), SRC)
  const a = analyze(map)

  it('classifies and assigns regions', () => {
    expect(map.sections.map((s) => s.kind)).toEqual(['vectors', 'code', 'data', 'bss', 'stack', 'debug'])
    expect(map.sections.map((s) => s.alloc)).toEqual(['load', 'load', 'load', 'nobits', 'nobits', 'noalloc'])
    expect(map.sections[2].region).toBe('RAM')
    expect(map.sections[2].loadRegion).toBe('FLASH')
    expect(map.regions.map((r) => r.kind)).toEqual(['flash', 'ram'])
    expect(map.addressDigits).toBe(8)
  })

  it('links symbols and derives sizes', () => {
    const by = Object.fromEntries(map.symbols.map((s) => [s.name, s]))
    expect(by.main.size).toBe(0x80)
    expect(by.main.sizeSource).toBe('derived')
    expect(by.helper.size).toBe(0x180)
    expect(by.memcpy.library).toBe('libc.a')
    expect(by.memcpy.type).toBe('func')
    expect(by.x.aliases).toEqual(['x_alias'])
    expect(by.x_alias).toBeUndefined()
    expect(by.buf.sizeSource).toBe('map')
    expect(by._estack.size).toBeUndefined()
  })

  it('computes region usage with load images', () => {
    const flash = a.regions.find((r) => r.region.name === 'FLASH')!
    const ram = a.regions.find((r) => r.region.name === 'RAM')!
    expect(flash.usedRun).toBe(0x500)
    expect(flash.usedLoad).toBe(0x40)
    expect(flash.used).toBe(0x540)
    expect(flash.percent).toBeCloseTo((0x540 / 0x10000) * 100)
    expect(ram.used).toBe(0x40 + 0x100 + 0x600)
    expect(flash.byKind).toEqual({ vectors: 0x100, code: 0x300, rodata: 0x100, data: 0x40 })
    /* heterogeneous .text is split into a code run and a rodata run that tile it */
    const textRuns = flash.placements.filter((p) => p.section === 1)
    expect(textRuns.map((p) => [p.kind, p.size])).toEqual([
      ['code', 0x300],
      ['rodata', 0x100],
    ])
    expect(flash.gaps).toEqual([{ start: 0x08000540, size: 0x10000 - 0x540 }])
  })

  it('summarizes like size(1)', () => {
    expect(a.size).toEqual({ text: 0x500, data: 0x40, bss: 0x700, rom: 0x540, ram: 0x740 })
  })

  it('aggregates modules and libraries', () => {
    const main = a.modules.find((m) => m.object === 'main.o')!
    expect(main.byKind).toEqual({ code: 0x200, rodata: 0x100, data: 0x40, bss: 0x100 })
    expect(main.rom).toBe(0x340)
    expect(main.ram).toBe(0x140)
    expect(a.libraries.map((l) => l.library)).toContain('libc.a')
    expect(a.modules.find((m) => m.object === '(linker)')!.byKind.stack).toBe(0x600)
  })

  it('checks reported totals', () => {
    const c = Object.fromEntries(a.checks.map((x) => [x.key, x]))
    expect(c['t.text'].ok).toBe(true)
    expect(c['t.flash'].ok).toBe(true)
    expect(c['t.bad'].ok).toBe(false)
  })

  it('applies overrides', () => {
    const b = analyze(map, { sections: { 4: { kind: 'heap' } }, regions: { FLASH: { length: 0x20000 } } })
    expect(b.regions.find((r) => r.region.name === 'RAM')!.byKind.heap).toBe(0x600)
    expect(b.regions.find((r) => r.region.name === 'FLASH')!.capacity).toBe(0x20000)
  })
})

describe('region synthesis', () => {
  it('clusters sections when the map declares no regions', () => {
    const p = mcuMap()
    p.regions = []
    const map = finalize(p, SRC)
    expect(map.regions.map((r) => [r.name, r.kind, r.synthetic])).toEqual([
      ['ROM', 'flash', true],
      ['RAM', 'ram', true],
    ])
    const a = analyze(map)
    expect(a.regions[0].percent).toBeNull()
    expect(a.regions[0].used).toBe(0x540)
  })
})
