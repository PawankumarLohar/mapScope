# Map formats

How each parser reads its format, how it is detected, and which totals printed
by the toolchain are recomputed as cross-checks. Sample maps for every format
are in `samples/<format>/` (provenance: `samples/SOURCES.md`); the regression
test `src/core/parsers/samples.test.ts` requires every sample to be detected
as its own format and to reproduce every toolchain total.

Detection runs on the first 256 KB of the file. A parser scores ≥ 0.9 only for
an unmistakable signature; the best two candidates above 0.35 are tried, then
the generic reader.

| Format | Parser | Signature (detection) | Cross-checks |
|---|---|---|---|
| GNU ld (binutils) | `gnu-ld.ts` | `Linker script and memory map`, `Memory Configuration` + `Name Origin Length`, `Archive member included …` | — (none printed); XC16/XC32 usage reports |
| Microchip XC16 / XC32 | `gnu-ld.ts` + `microchip.ts` | usage-report headings, `xc16`/`xc32`/`pic30` paths | per-region totals of the "Memory-Usage Report" |
| LLVM lld | `lld.ts` | `VMA LMA Size Align Out In Symbol` header | — |
| Arm Compiler (armlink) | `armlink.ts` | `Component: … Tool: armlink`, `ARM Linker, 5.x`, `Execution Region … (Exec base:` | Total RO / RW / ROM size; Code, RW, ZI grand totals |
| IAR ILINK | `iar.ts` | `IAR ELF Linker V…` | read-only code, read-only data, read-write data |
| IAR XLINK | `iar-xlink.ts` | `IAR Universal Linker V…`, `SEGMENTS IN ADDRESS ORDER` | "N bytes of X memory" per space |
| TI (armcl, tiarmclang, cl430, cl2000, cl6x) | `ti.ts` | `… Linker` banner, `SECTION ALLOCATION MAP` + `MEMORY CONFIGURATION` | region `used` column; module summary code / ro data / rw data |
| MPLAB XC8, HI-TECH PICC | `xc8.ts` | `Machine type is …` + psect table | region used = class extent − unused ranges |
| Microchip MPLINK | `mplink.ts` | `MPLINK x.y, LINKER`, `Section Info` table | "N out of M program addresses used" |
| SDCC (sdld / ASxxxx) | `sdcc.ts` | `ASxxxx Linker V…`, `Area Addr Size Decimal Bytes (Attributes)` | — |
| CodeWarrior SmartLinker | `codewarrior.ts` | `SECTION-ALLOCATION SECTION`, `SmartLinker` | READ_ONLY / READ_WRITE summary |
| Renesas, TASKING, COSMIC, Green Hills | `generic.ts` (named) | product banners / table headings | — |
| Anything else | `generic.ts` | — | — |

## Format notes

**GNU ld.** Output sections start in column 0, input sections in column 1,
symbols and assignments deeper. Long names wrap onto the next line. Sections
listed after `OUTPUT(...)` are non-allocated metadata (except on Microchip,
whose best-fit allocator lists them there). A section whose load address is
already claimed by another section holds no image bytes (NOLOAD). `*fill*`
following `. = . + _Min_Heap_Size` / `_Min_Stack_Size` is split into heap and
stack reservations. AVR scripts state family-wide limits, so known devices
(`crtm328p.o` → ATmega328P) get datasheet sizes.

**XC32** indents output sections by one column and input sections by two.
**XC16** is a Harvard machine: program memory in PC units (2 per 24-bit
instruction word, 1.5 bytes each), data memory in bytes, with overlapping
numbers. The "Program Memory" / "Data Memory" usage tables decide each
section's space; PSV constants listed at their data-window address are moved
to their program-memory address.

**lld** is a fixed-column table; the `Out` column position comes from the
header, input sections are 8 columns deeper and symbols 16. Symbol rows carry
`st_size`. No memory regions are printed, so they are inferred from addresses.
Thumb function symbols have bit 0 set and are corrected.

**armlink** execution regions become heterogeneous sections (rows typed
Code / Data RO / Data RW / Zero); load regions become non-volatile regions and
execution regions outside them RAM regions (`Max: 0xffffffff` = unbounded).
Older maps omit the load address of RW regions: it follows the RO regions in
the load region. Compressed RW data (`COMPRESSED[0xe8]`) occupies the
compressed size in flash.

**IAR ILINK** numbers use `'` as digit separator. Each placement group
(`"P2", part 1 of 3`) is a section; `<Block>` and `<Init block>` containers are
skipped in favour of their contents. Initializer bytes are read-only data.
Ranges in the placement directives become regions; when a directive only
names blocks, the contents decide ROM vs RAM. Constant vector tables count as
read-only data, as IAR counts them.

**TI** maps carry a `used` column per memory range — every region is checked.
Library names carry over to continuation rows (`: boot.obj (.text)`).
C2000/C55x are word addressed (16-bit units); several `PAGE`s are separate
address spaces. Sections built from linker-command reservations without input
objects are not part of the module summary. Code copied to fast RAM
(`RUN ADDR =`) is counted at both its load and run address, as TI does; on
C6000 the vector table is code.

**XC8 / HI-TECH** psects become sections; classes CODE, COMMON/COMRAM, BANKn,
EEDATA, CONFIG and IDLOC become regions whose extent is the union of used
segments and unused ranges. PIC10/12/16 program memory counts 12/14-bit words;
PIC18 is byte addressed. Contiguous RAM banks are merged.

**SDCC** areas become sections; on the 8051 the CODE / XDATA / BIT attributes
select the code, xdata and bit spaces. Absolute areas listed at address 0 are
left out (their real address is not printed).

**CodeWarrior** absolute `N/I` sections are I/O registers and are not memory.
Placement segments become regions without a capacity (the `.prm` file defines
them).
