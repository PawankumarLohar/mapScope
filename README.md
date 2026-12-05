# MapScope

MapScope shows you what is inside your firmware's flash and RAM. You give it
the linker `.map` file from your build, and it draws the memory layout, lists
every section and symbol, and tells you which files take the most space.

It runs in the browser. Your map file is read on your own computer and is
never uploaded anywhere.

![MapScope home page](docs/images/home.png)

## Why I built this

Every embedded toolchain writes a map file, but each one uses its own format,
and they are long and hard to read. When flash or RAM starts running out, you
usually end up scrolling through thousands of lines to find out why.
MapScope reads the map for you and turns it into pictures and tables.

## What you can do with it

- **See the memory layout.** Code, constants, initialized data, BSS, heap and
  stack are drawn as one column, with the start and end address of each part.
- **Check every memory region.** Each region (FLASH, RAM, CCM, ...) is drawn at
  its real addresses, with how much is used and how much is free.
- **Find what is big.** Search and sort all sections, symbols, object files and
  libraries.
- **Compare two builds.** Load an older map next to the new one to see what
  grew or shrank.
- **Trust the numbers.** When the linker prints its own totals (for example
  Keil's "Total ROM Size" or IAR's "bytes of readonly code memory"), MapScope
  recalculates them from the sections and shows whether they match.
- **Export.** Save sections, symbols or modules as CSV, the full result as JSON,
  or a short report as Markdown.

![Memory segments with addresses](docs/images/segments.png)

![Memory regions at their real addresses](docs/images/regions.png)

## Supported toolchains

| Toolchain | Typical chips |
|---|---|
| GNU ld (GCC) | Arm Cortex-M, RISC-V, AVR, MSP430, ESP32 |
| LLVM lld | Clang and Rust (rust-lld) builds |
| Keil MDK / Arm Compiler 5 and 6 | Arm Cortex-M |
| IAR (ILINK and XLINK) | Arm, Renesas RX and RH850, 8051 |
| Texas Instruments | TI Arm, MSP430, C2000, C6000 |
| Microchip XC8 and MPLINK | PIC10, PIC12, PIC16, PIC18 |
| Microchip XC16 and XC32 | dsPIC, PIC24, PIC32 |
| SDCC | 8051, HC08, STM8, Z80 |
| CodeWarrior | HC08, HCS12 |

Maps from Renesas, TASKING, COSMIC and Green Hills linkers, or from anything
else, go through a simpler fallback reader. It finds the sections, but the
result is less detailed. The app tells you when this happens.

Chips with separate program and data memory (PIC, dsPIC, TI C2000) are handled
properly: each memory space is kept apart and sizes are shown in the chip's own
units (words, PC units or bytes).

## Try it

The fastest way is to open the app and pick one of the example maps on the
home page. The `samples/` folder has 39 real map files from public projects,
one folder per toolchain.

### Run it locally

You need [Node.js](https://nodejs.org) 22.18 or newer.

```sh
git clone <this repo>
cd map_file_analyzer
npm install
npm run dev
```

Then open http://localhost:5173 and drop a `.map` file on the page.

### One HTML file, no install

```sh
npm run build:single
```

This creates `dist-single/index.html`. It contains the whole app in one file
(about 1.2 MB). You can copy it anywhere and open it by double-clicking. It
works offline. Do not open the `index.html` in the project root directly; that
one only works with `npm run dev`.

### Command line

There is also a small command-line tool that uses the same parsers:

```sh
node cli/mapscope.ts build/firmware.map
node cli/mapscope.ts build/firmware.map --sections --symbols 20
node cli/mapscope.ts build/firmware.map --json > memory.json
node cli/mapscope.ts build/firmware.map --max RAM=90
```

With `--max`, the tool exits with code 2 when a region is fuller than the given
percentage, so you can use it as a check in CI.

## Where to find your map file

| Tool | Where |
|---|---|
| GCC / Clang | add `-Wl,-Map=firmware.map` to the linker flags |
| Rust (embedded) | add `-C link-arg=-Map=firmware.map` |
| STM32CubeIDE | `Debug/<project>.map` |
| ESP-IDF | `build/<project>.map` |
| Keil µVision | Options for Target > Listing > Linker Listing, then `Listings/<project>.map` |
| IAR Embedded Workbench | Options > Linker > List > Generate linker map file |
| TI Code Composer Studio | `Debug/<project>.map` |
| MPLAB X | `dist/default/production/<project>.map` |

## Building and testing

```sh
npm test              # parser and analysis tests
npm run typecheck     # TypeScript
npm run lint          # oxlint
npm run build         # static site in dist/
```

The tests parse every map in `samples/` and fail if any of them is detected as
the wrong format or if a total printed by the linker does not match what
MapScope computes.

## How it is put together

- `src/core/` reads and analyzes map files. It has no UI code, so the same
  code runs in the browser, in a Web Worker and in Node.
  - `parsers/` has one file per map format.
  - `model.ts` describes the data every parser produces.
  - `analyze.ts` works out region usage, segment sizes, modules and the
    cross-checks.
- `src/app/` is the React user interface.
- `src/worker/` parses the file in the background so the page stays responsive.
- `cli/` is the command-line tool.
- `docs/formats/` explains how each format is read and checked.

The app uses React, TypeScript and Vite. There is no backend.

## Known limits

- The fallback reader is a best effort. It can miss sections or guess their
  type wrong.
- Some maps do not say how big a memory region is (LLVM lld, SDCC). In that case
  MapScope shows how much is used but cannot show a percentage. You can type the
  size in on the Sections page.
- Section types are guessed from their names. If a guess is wrong, you can
  change it on the Sections page and everything updates.

## Adding a map format or a sample

If your toolchain is not supported well, a sample map file helps the most.
To add one:

1. Put the file in `samples/<toolchain>/`.
2. Add a line for it in `samples/SOURCES.md` with where it came from and its
   license.
3. Add it to `src/app/samples.ts` if it should show up in the app.

A new parser goes in `src/core/parsers/` and gets registered in
`src/core/registry.ts`. Read `src/core/model.ts` first.

## Credits

- This project started from
  [GCCMapAnalyzer](https://github.com/gabor-budai/GCCMapAnalyzer) by Gabor
  Budai (MIT license).
- The handwriting font is [Patrick Hand](https://github.com/google/fonts/tree/main/ofl/patrickhand)
  by Patrick Wagesreiter, under the SIL Open Font License
  (`src/app/assets/fonts/PatrickHand-OFL.txt`). It ships with the app, so
  nothing is loaded from a font service.
- The example maps come from public open-source projects. Each file keeps the
  license of its project; see `samples/SOURCES.md`.
