# MapScope

MapScope shows you what is inside your firmware's flash and RAM. You give it
the linker `.map` file from your build, and it draws the memory layout, lists
every section and symbol, and tells you which files take the most space.

It runs in the browser. Your map file is read on your own computer and is
never uploaded anywhere.

**Try it without installing anything:** clone or download this repository and
open [`docs/index.html`](docs/index.html) in your browser. See
[Open it right away](#open-it-right-away).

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

### Open it right away

The repository includes a ready-built copy of the app,
[`docs/index.html`](docs/index.html). It is a single file (about 1.2 MB) with
everything inside it, so it needs no install, no build and no internet
connection.

1. Get the code: `git clone https://github.com/PawankumarLohar/mapScope.git`,
   or on GitHub click **Code > Download ZIP** and unzip it.
2. Open `docs/index.html` in Chrome, Edge, Firefox or Safari. Double-click it
   in your file manager, or run:

   | System | Command (from the `mapScope` folder) |
   |---|---|
   | macOS | `open docs/index.html` |
   | Windows | `start docs\index.html` |
   | Linux | `xdg-open docs/index.html` |

3. Drop your `.map` file on the page, or click one of the examples.

To keep the file small, it includes 8 of the example maps. The `samples/`
folder has all 39 real map files from public projects, one folder per
toolchain. You can drop any of them on the page, or run the development
server below, which lists them all.

Do not open the `index.html` in the project root. That is the source page for
the development server and shows a blank page on its own.

### Install and run from source

You need [Git](https://git-scm.com) and [Node.js](https://nodejs.org) 22.18 or
newer. Check what you have with `node --version`.

**macOS**

With [Homebrew](https://brew.sh):

```sh
brew install node git
```

Or download the LTS installer from [nodejs.org](https://nodejs.org). Git
also comes with Apple's command line tools (`xcode-select --install`).

**Windows**

In PowerShell or Command Prompt:

```powershell
winget install OpenJS.NodeJS.LTS
winget install Git.Git
```

Then close the terminal and open a new one so that `node` and `git` are
found. You can also use the installers from [nodejs.org](https://nodejs.org)
and [git-scm.com](https://git-scm.com).

**Linux**

The Node.js package in many distributions is too old, so install it with
[nvm](https://github.com/nvm-sh/nvm#installing-and-updating). Follow the
install steps there, open a new terminal, then run:

```sh
nvm install --lts
```

Install Git with your package manager, for example
`sudo apt install git` (Debian, Ubuntu), `sudo dnf install git` (Fedora) or
`sudo pacman -S git` (Arch).

**Then, on any system**

```sh
git clone https://github.com/PawankumarLohar/mapScope.git
cd mapScope
npm install
npm run dev
```

Open http://localhost:5173 and drop a `.map` file on the page.

To build the app yourself:

```sh
npm run build:docs    # rebuilds docs/index.html, the single-file app
npm run build         # static site in dist/, to host on any web server
```

### Command line

There is also a small command-line tool that uses the same parsers. It only
needs Node.js, so it works right after cloning, without `npm install`:

```sh
node cli/mapscope.ts build/firmware.map
node cli/mapscope.ts build/firmware.map --sections --symbols 20
node cli/mapscope.ts build/firmware.map --json > memory.json
node cli/mapscope.ts build/firmware.map --max RAM=90
node cli/mapscope.ts build/firmware.map --detect
```

`--detect` shows which format the file was recognized as, and `--format ID`
forces a format. With `--max`, the tool exits with code 2 when a region is
fuller than the given percentage, so you can use it as a check in CI.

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
| MPLAB X | `dist/default/production/<project>.X.production.map` |

## Building and testing

```sh
npm test              # parser and analysis tests
npm run typecheck     # TypeScript
npm run lint          # oxlint
npm run build         # static site in dist/
npm run build:docs    # single-file app in docs/index.html
```

`docs/index.html` is generated. After changing anything in `src/`, run
`npm run build:docs` and commit the new file, so the ready-built copy stays
up to date.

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
- `docs/index.html` is the ready-built app (generated by `npm run build:docs`).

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
