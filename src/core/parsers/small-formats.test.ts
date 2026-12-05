/**
 * Formats without a bundled sample: minimal hand-written maps that follow the
 * documented layouts (see docs/formats/README.md).
 */
import { describe, expect, it } from 'vitest'
import { analyze } from '../analyze.ts'
import { detectFormat, parseLinkMap } from '../registry.ts'

const MPLINK = `MPLINK 5.08, LINKER
Linker Map File - Created Wed Dec 21 14:57:15 2016

                                 Section Info
                  Section       Type    Address   Location Size(Bytes)
                ---------  ---------  ---------  ---------  ---------
                 RES_VECT       code   0x000000    program   0x000008
                MAIN_PROG       code   0x000008    program   0x000100
                   .cinit    romdata   0x000108    program   0x000002
             .udata_main.o      udata   0x000060       data   0x000010
             .idata_main.o      idata   0x000070       data   0x000004


                              Program Memory Usage
                               Start         End
                           ---------   ---------
                            0x000000    0x000109
            266 out of 33048 program addresses used, program memory utilization is 0%


                              Symbols - Sorted by Address
                     Name    Address   Location    Storage File
                ---------  ---------  ---------  --------- ---------
                    _main   0x000008    program     extern C:\\proj\\main.c
                  counter   0x000060       data     extern C:\\proj\\main.c
`

const XLINK = `################################################################################
#                                                                              #
#      IAR Universal Linker V6.4.6.89                                          #
#           Target CPU    =  x51                                               #
################################################################################

                ****************************************
                *                                      *
                *      SEGMENTS IN ADDRESS ORDER       *
                *                                      *
                ****************************************


SEGMENT              SPACE    START ADDRESS   END ADDRESS     SIZE  TYPE  ALIGN
=======              =====    =============   ===========     ====  ====  =====
INTVEC               CODE          00000000 - 00000085          86   com    0
CSTART               CODE          00000086 - 00000149          C4   rel    0
<BANKED_CODE> 1      CODE          00010000 - 000100FF         100   rel    0
XDATA_Z              XDATA         00000100 - 0000012F          30   rel    0
XDATA_I              XDATA         00000130 - 0000013F          10   rel    0
XSTACK               XDATA         00000140 - 0000023F         100   rel    0
DATA_Z               DATA          00000030 - 00000037           8   rel    0

                ****************************************
                *        END OF CROSS REFERENCE        *
                ****************************************

     586 bytes of CODE  memory
       8 bytes of DATA  memory
     320 bytes of XDATA memory

Errors: none
Warnings: none
`

describe('MPLINK', () => {
  it('is detected and parsed, with the program-address check', () => {
    expect(detectFormat(MPLINK)[0].id).toBe('mplink')
    const map = parseLinkMap(MPLINK, 'okos.map')
    expect(map.format.id).toBe('mplink')
    expect(map.sections.map((s) => [s.name, s.space, s.kind])).toEqual([
      ['RES_VECT', 'program', 'vectors'],
      ['MAIN_PROG', 'program', 'code'],
      ['.cinit', 'program', 'rodata'],
      ['.udata_main.o', 'data', 'bss'],
      ['.idata_main.o', 'data', 'data'],
    ])
    const a = analyze(map)
    expect(a.checks).toEqual([expect.objectContaining({ key: 'mplink.program', reported: 266, computed: 266, ok: true })])
    expect(map.symbols.find((s) => s.name === '_main')).toMatchObject({ space: 'program', object: 'C:\\proj\\main.c' })
  })
})

describe('IAR XLINK', () => {
  it('reads segments per space, banked groups and the per-space totals', () => {
    expect(detectFormat(XLINK)[0].id).toBe('iar-xlink')
    const map = parseLinkMap(XLINK, 'cc2541.map')
    expect(map.format.id).toBe('iar-xlink')
    expect(map.target.arch).toBe('8051')
    expect(map.sections.find((s) => s.name === 'BANKED_CODE (1)')).toMatchObject({ space: 'CODE', address: 0x10000, kind: 'code' })
    expect(map.sections.find((s) => s.name === 'XDATA_Z')?.kind).toBe('bss')
    expect(map.sections.find((s) => s.name === 'XDATA_I')?.kind).toBe('data')
    expect(map.sections.find((s) => s.name === 'XSTACK')?.kind).toBe('stack')
    const a = analyze(map)
    expect(a.checks.map((c) => [c.key, c.ok])).toEqual([
      ['xlink.CODE', true],
      ['xlink.DATA', true],
      ['xlink.XDATA', true],
    ])
  })
})
