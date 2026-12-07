# MapScope — firmware linker-map analyzer

Client-side web app (React 19 + TypeScript 7 + Vite 8) that parses linker `.map` files from any
embedded toolchain and visualizes memory usage. Everything runs in the browser (Web Worker); no server.

## Commands

Node is installed project-locally (there is no global node). Prefix every command:

```sh
export PATH="$PWD/.tools/node/bin:$PATH"   # run from the project root
npm test              # vitest run (all *.test.ts)
npx vitest run src/core/parsers/armlink.test.ts   # one file
npm run typecheck     # tsc -b (must stay clean)
npm run lint          # oxlint
npm run dev           # vite dev server (http://localhost:5173)
npm run build         # static site → dist/
npm run build:single  # single self-contained HTML → dist-single/
npm run build:docs    # same, copied to docs/index.html (committed ready-built app; rerun after UI/core changes)
node cli/mapscope.ts <file.map>   # CLI (Node runs .ts directly)
node scripts/survey.ts [filter]   # parse every sample, print format / totals / failed cross-checks
node scripts/shot.ts --map samples/x/y.map --view memory --out /tmp/x.png --full   # screenshot (Playwright)
```

## Layout

- `src/core/` — framework-free parsing & analysis. Must run in browser, worker and Node: no DOM, no React, no Node APIs (tests may use `node:fs`).
  - `model.ts` — THE contract (ParsedMap → LinkMap → Analysis). Read it first.
  - `classify.ts` (name/attribute → SectionKind), `kinds.ts` (kind metadata), `util.ts` (number/path helpers, `WarningSink`).
  - `finalize.ts` — normalizes any parser output (regions, symbol linking, derived sizes).
  - `analyze.ts` — region usage, placements (diagram bands), kind totals, modules/libraries, checks vs toolchain totals.
  - `registry.ts` — detection + `parseLinkMap()`; `parsers/<format>.ts` — one parser per format.
- `src/app/` — React UI. `src/worker/` — parse worker.
- `samples/<format>/*.map` — real public map files + `SOURCES.md` provenance. Never edit sample files.
- `docs/formats/README.md` — how each format is read, detected and cross-checked.
- `reference/` — original single-file GNU ld analyzer we started from (MIT). Read-only.

## Conventions

- `erasableSyntaxOnly`: no `enum`, no `namespace`, no constructor parameter properties. Use union types / `as const` objects.
- `verbatimModuleSyntax`: use `import type` for types. Relative imports always include the extension (`./model.ts`) so Node can run the code directly.
- Parsers: implement `MapParser` from `model.ts`. `detect(sample)` is cheap, pure, never throws (≥ 0.9 only for unmistakable signatures). `parse()` is linear-time (files can be 30 MB), never uses catastrophic-backtracking regexes, and reports recoverable problems as warnings instead of throwing.
- Sizes/addresses are in address units of their `AddressSpace` (bytes unless the space says otherwise).
- Put toolchain-printed totals in `reportedTotals` with a `query` so `analyze()` cross-checks them automatically; parser tests assert those checks pass.
- Do not modify core contract files (`model.ts`, `classify.ts`, `finalize.ts`, `analyze.ts`, `util.ts`, `registry.ts`, `kinds.ts`) from a parser task — keep format-specific logic inside the parser and report needed core changes.
- Tests live next to code as `*.test.ts` and read samples with `node:fs` relative to the project root.
- `src/core/parsers/samples.test.ts` requires every sample to be detected as its folder's format, parse without fallback and pass every toolchain cross-check. Adding a sample = add the file + a row in `samples/SOURCES.md` + an entry in `src/app/samples.ts`.
- Parsers without a public sample (Renesas, TASKING, COSMIC, Green Hills) are signature-detected and read by `parsers/generic.ts`; replace with a dedicated parser when a sample is available.
