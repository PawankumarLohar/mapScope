import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { analyze } from '../analyze.ts'
import { detectFormat, parseLinkMap } from '../registry.ts'

const read = (p: string) => readFileSync(new URL(`../../../${p}`, import.meta.url), 'utf8')

describe('gnu-ld: STM32H723 LwIP (arm-none-eabi-gcc 15.3.1)', () => {
  const text = read('samples/gnu-ld/stm32h723-lwip-udp-echo.map')
  const map = parseLinkMap(text, 'stm32h723-lwip-udp-echo.map')
  const a = analyze(map)
  const sec = (name: string) => map.sections.find((s) => s.name === name)!
  const region = (name: string) => a.regions.find((r) => r.region.name === name)!

  it('is detected as GNU ld with high confidence', () => {
    expect(detectFormat(text)[0]).toMatchObject({ id: 'gnu-ld' })
    expect(detectFormat(text)[0].confidence).toBeGreaterThan(0.9)
    expect(map.format.id).toBe('gnu-ld')
    expect(map.format.version).toBe('15.3.1')
  })

  it('reads target information', () => {
    expect(map.target.arch).toBe('arm')
    expect(map.target.archName).toBe('Arm Cortex-M7')
    expect(map.target.device).toBe('STM32H723ZGTX')
    expect(map.target.output).toBe('LwIP_UDP_Echo_Server.elf')
    expect(map.target.outputFormat).toBe('elf32-littlearm')
  })

  it('reads the Memory Configuration (without *default*)', () => {
    expect(map.regions.map((r) => [r.name, r.origin, r.length, r.attributes])).toEqual([
      ['ITCMRAM', 0x00000000, 0x00010000, 'xrw'],
      ['RAM', 0x20000000, 0x00020000, 'xrw'],
      ['RAM_D2', 0x30000000, 0x00008000, 'xrw'],
      ['ROM', 0x08000000, 0x00100000, 'xr'],
    ])
  })

  it('reads output sections, including wrapped names', () => {
    expect(sec('.isr_vector')).toMatchObject({ address: 0x08000000, size: 0x2cc, kind: 'vectors', alloc: 'load', region: 'ROM' })
    expect(sec('.text')).toMatchObject({ address: 0x080002d0, size: 0x1156c, kind: 'code' })
    expect(sec('.rodata')).toMatchObject({ address: 0x0801183c, size: 0x2c60, kind: 'rodata' })
    expect(sec('.ARM')).toMatchObject({ size: 0x8, kind: 'rodata' })
    expect(sec('.data')).toMatchObject({ address: 0x20000000, size: 0x9c, loadAddress: 0x080144ac, kind: 'data', region: 'RAM', loadRegion: 'ROM' })
    expect(sec('.bss')).toMatchObject({ address: 0x2000009c, size: 0x717c, kind: 'bss', alloc: 'nobits' })
    expect(sec('._user_heap_stack')).toMatchObject({ address: 0x20007218, size: 0x2000, alloc: 'nobits' })
    expect(sec('.debug_info')).toMatchObject({ size: 0x200ee, kind: 'debug', alloc: 'noalloc' })
    expect(sec('.debug_rnglists').alloc).toBe('noalloc')
  })

  it('treats .lwip_sec (shares .bss load address) as NOLOAD', () => {
    expect(sec('.lwip_sec')).toMatchObject({ address: 0x30000000, size: 0x3283, alloc: 'nobits', region: 'RAM_D2' })
    expect(sec('.lwip_sec').loadAddress).toBeUndefined()
  })

  it('splits the heap/stack reservation', () => {
    const ram = region('RAM')
    const parts = ram.placements.filter((p) => map.sections[p.section].name === '._user_heap_stack')
    expect(parts.map((p) => [p.kind, p.size])).toEqual([
      ['heap', 0x1000],
      ['stack', 0x1000],
    ])
  })

  it('computes region usage like the toolchain would', () => {
    expect(region('ROM').used).toBe(0x2cc + 0x1156c + 0x2c60 + 0x8 + 0x4 + 0x4 + 0x9c)
    expect(region('RAM').used).toBe(0x9c + 0x717c + 0x2000)
    expect(region('RAM_D2').used).toBe(0x3283)
    expect(region('ITCMRAM').used).toBe(0)
    expect(a.size).toMatchObject({ text: 83112, data: 156, bss: 50175 })
  })

  it('links symbols to input sections and objects', () => {
    const main = map.symbols.find((s) => s.name === 'main')!
    expect(main.object).toMatch(/main\.c\.obj$/)
    expect(main.type).toBe('func')
    expect(main.size).toBeGreaterThan(0)
    const vectors = map.symbols.find((s) => s.name === 'g_pfnVectors')!
    expect(vectors.size).toBe(0x2cc)
    const estack = map.symbols.find((s) => s.name === '_estack')
    expect(estack?.linkerGenerated).toBe(true)
  })

  it('records archive inclusion reasons', () => {
    const r = map.inclusions.find((x) => x.object === '_aeabi_uldivmod.o')!
    expect(r.library).toMatch(/libgcc\.a$/)
    expect(r.symbol).toBe('__aeabi_uldivmod')
  })

  it('groups libraries', () => {
    const libs = a.libraries.map((l) => l.library)
    expect(libs).toContain('(application)')
    expect(libs).toContain('libc_nano.a')
    /* libgcc members are included (see inclusions) but their sections were garbage-collected */
    expect(libs).not.toContain('libgcc.a')
  })
})

describe('gnu-ld: robustness', () => {
  it('handles CRLF line endings identically', () => {
    const text = read('samples/gnu-ld/stm32h723-lwip-udp-echo.map')
    const crlf = text.replace(/\r?\n/g, '\r\n')
    const a = parseLinkMap(text, 'a.map')
    const b = parseLinkMap(crlf, 'b.map')
    expect(b.sections.length).toBe(a.sections.length)
    expect(b.symbols.length).toBe(a.symbols.length)
  })

  it('parses a minimal hand-written map', () => {
    const mini = [
      'Memory Configuration',
      '',
      'Name             Origin             Length             Attributes',
      'FLASH            0x00000000         0x00008000         xr',
      'RAM              0x20000000         0x00002000         xrw',
      '*default*        0x00000000         0xffffffff',
      '',
      'Linker script and memory map',
      '',
      '.text           0x00000000      0x100',
      ' .text          0x00000000      0x100 main.o',
      '                0x00000000                main',
      '                0x00000080                helper',
      '.data           0x20000000       0x10 load address 0x00000100',
      ' .data          0x20000000       0x10 main.o',
      '                0x20000000                counter',
      '.bss            0x20000010       0x20',
      ' .bss           0x20000010       0x20 main.o',
      'OUTPUT(a.elf elf32-littlearm)',
      '.comment        0x00000000       0x10',
    ].join('\n')
    const map = parseLinkMap(mini, 'mini.map')
    const a = analyze(map)
    expect(a.regions.find((r) => r.region.name === 'FLASH')!.used).toBe(0x110)
    expect(a.regions.find((r) => r.region.name === 'RAM')!.used).toBe(0x30)
    expect(map.symbols.find((s) => s.name === 'helper')!.size).toBe(0x80)
    expect(map.sections.find((s) => s.name === '.comment')!.alloc).toBe('noalloc')
  })
})
