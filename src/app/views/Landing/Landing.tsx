import { useEffect, useMemo, useState, type DragEvent } from 'react'
import { CheckCircle2, GitCompareArrows, Layers, Lock, Search } from 'lucide-react'
import { useApp } from '../../store.ts'
import { MemoryColumn } from '../../components/MemoryColumn.tsx'
import { BrushFlecks, HandNote, type HandParagraph } from '../../components/HandNote.tsx'
import { AVAILABLE_SAMPLES, FEATURED_SAMPLES, loadSample, sampleFileName, sourceUrl, type SampleInfo } from '../../samples.ts'
import { SEGMENT_LABEL, segmentBands, type Band } from '../../lib/bands.ts'
import { parseInBackground } from '../../../worker/client.ts'
import { formatBytes } from '../../lib/format.ts'
import { useFilePicker } from '../../lib/useFilePicker.tsx'
import styles from './Landing.module.css'

/** Placeholder figure shown until the example map has been read (no addresses). */
const HERO_BANDS: Band[] = (
  [
    ['code', 30],
    ['data', 9],
    ['bss', 14],
    ['heap', 10],
    ['free', 34],
    ['stack', 10],
  ] as const
).map(([kind, size]) => ({ key: kind, kind, label: SEGMENT_LABEL[kind], size, bytes: size }))

/** The example whose real segments and addresses are drawn on the home page. */
const FIGURE_SAMPLE_ID = 'armlink/stm32f103-adc-polling-armcc-5.05'

interface Figure {
  bands: Band[]
  digits: number
  sample: SampleInfo
}

/** Read the example map (in the parse worker) and turn it into segment bands with addresses. */
function useExampleFigure(): Figure | null {
  const [figure, setFigure] = useState<Figure | null>(null)
  useEffect(() => {
    const sample = AVAILABLE_SAMPLES.find((x) => x.id === FIGURE_SAMPLE_ID) ?? AVAILABLE_SAMPLES[0]
    if (!sample) return
    let alive = true
    loadSample(sample)
      .then((text) => parseInBackground(text, sampleFileName(sample)))
      .then(({ map, analysis }) => {
        if (alive) setFigure({ bands: segmentBands(map, analysis), digits: map.addressDigits, sample })
      })
      .catch(() => {
        /* keep the placeholder figure */
      })
    return () => {
      alive = false
    }
  }, [])
  return figure
}

/** The explainer, lettered like a page from an illustrated science book. */
const WHAT_IS_A_MAP: HandParagraph[] = [
  {
    lines: [
      { text: 'A map file is the detailed' },
      { text: 'report of a build, generally' },
      { text: 'written at the final stage' },
      { text: 'of linking, when every', indent: 3 },
      { text: 'byte gets its address.', indent: 7 },
    ],
  },
  {
    lines: [
      { text: 'Map files are classified' },
      { text: 'as different formats depending' },
      { text: 'on which linker', indent: 3 },
      { text: 'produced them.', indent: 6 },
    ],
  },
  {
    lines: [
      { text: 'Inside are the memory regions,' },
      { text: 'sections and symbols, and' },
      { text: 'how full flash and', indent: 3 },
      { text: 'RAM really are.', indent: 6 },
    ],
  },
]

const WHERE_TO_FIND: Array<{ tool: string; how: string; code: string }> = [
  { tool: 'GCC / Clang', how: 'Add to the linker flags', code: '-Wl,-Map=firmware.map' },
  { tool: 'Rust (embedded)', how: 'Add to the rustflags', code: '-C link-arg=-Map=firmware.map' },
  { tool: 'STM32CubeIDE', how: 'Written on every build', code: 'Debug/<project>.map' },
  { tool: 'ESP-IDF', how: 'Written on every build', code: 'build/<project>.map' },
  { tool: 'Keil µVision', how: 'Options for Target › Listing › Linker Listing', code: 'Listings/<project>.map' },
  { tool: 'IAR Embedded Workbench', how: 'Options › Linker › List › Generate linker map file', code: 'Debug/List/<project>.map' },
  { tool: 'TI Code Composer Studio', how: 'Written on every build (--map_file)', code: 'Debug/<project>.map' },
  { tool: 'MPLAB X (XC8 / XC16 / XC32)', how: 'Written on every build', code: 'dist/default/production/*.map' },
]

const TOOLCHAINS: Array<{ name: string; detail: string }> = [
  { name: 'GNU ld', detail: 'arm-none-eabi, RISC-V, AVR, MSP430, Xtensa / ESP-IDF, x86' },
  { name: 'LLVM lld', detail: 'Clang, Rust (rust-lld), Zephyr' },
  { name: 'Arm Compiler', detail: 'Keil MDK armlink 5 & 6' },
  { name: 'IAR', detail: 'ILINK for Arm, RX, RH850 · XLINK for 8051, MSP430' },
  { name: 'Texas Instruments', detail: 'Arm, Arm Clang, MSP430, C2000, C6000' },
  { name: 'MPLAB XC8 / MPLINK', detail: '8-bit PIC10/12/16/18' },
  { name: 'MPLAB XC16 / XC32', detail: 'dsPIC, PIC24, PIC32' },
  { name: 'SDCC', detail: '8051, HC08, STM8, Z80' },
  { name: 'CodeWarrior', detail: 'HC(S)08, HCS12 SmartLinker' },
  { name: 'Anything else', detail: 'Renesas, TASKING, COSMIC, Green Hills and unknown maps via a heuristic table reader' },
]

const FEATURES = [
  {
    icon: Layers,
    title: 'Segments, with their addresses.',
    body: 'Code, data, BSS, heap and stack as one vertical column with real start and end addresses — or every region on its own.',
  },
  {
    icon: CheckCircle2,
    title: 'Checked against the toolchain.',
    body: 'Totals the linker prints itself are recomputed from the sections, so you know the numbers add up.',
  },
  {
    icon: Search,
    title: 'Find the heavy hitters.',
    body: 'Every section, symbol, object file and library, sortable and searchable — even in 30 MB maps.',
  },
  {
    icon: GitCompareArrows,
    title: 'See what a change costs.',
    body: 'Load a second build to compare region usage, sections and symbols side by side.',
  },
]

function SampleCard({ s, onOpen, busy }: { s: SampleInfo; onOpen: (s: SampleInfo) => void; busy: boolean }) {
  return (
    <button type="button" className={`card card-hover ${styles.sample}`} onClick={() => onOpen(s)} disabled={busy}>
      <span className={styles.sampleArch}>{s.arch}</span>
      <span className={styles.sampleTitle}>{s.device}</span>
      <span className={styles.sampleSub}>{s.title}</span>
      {s.blurb && <span className={styles.sampleBlurb}>{s.blurb}</span>}
      <span className={styles.sampleMeta}>
        <span>{s.toolchain}</span>
        <span>{formatBytes(s.bytes)}</span>
      </span>
    </button>
  )
}

export function Landing() {
  const openFile = useApp((s) => s.openFile)
  const openText = useApp((s) => s.openText)
  const status = useApp((s) => s.status)
  const [showAll, setShowAll] = useState(false)
  const [over, setOver] = useState(false)
  const picker = useFilePicker((f) => void openFile(f))
  const busy = status === 'parsing'
  const figure = useExampleFigure()

  const openSample = async (s: SampleInfo) => {
    try {
      const text = await loadSample(s)
      await openText(text, sampleFileName(s), 'primary', s.id)
    } catch (e) {
      useApp.setState({ error: e instanceof Error ? e.message : String(e) })
    }
  }

  const grouped = useMemo(() => {
    const m = new Map<string, SampleInfo[]>()
    for (const s of AVAILABLE_SAMPLES) {
      const key = s.id.split('/')[0]
      m.set(key, [...(m.get(key) ?? []), s])
    }
    return [...m.entries()]
  }, [])

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    ;(e.nativeEvent as globalThis.DragEvent & { mapscopeHandled?: boolean }).mapscopeHandled = true
    setOver(false)
    const f = e.dataTransfer.files?.[0]
    if (f) void openFile(f)
  }

  return (
    <div className={styles.landing}>
      {picker.input}

      {/* ── hero ── */}
      <section className={`container ${styles.hero}`}>
        <div className={`t-eyebrow ${styles.eyebrow} anim-fade-up`}>MapScope</div>
        <h1 className={`t-hero ${styles.heroTitle} anim-fade-up`}>
          See where every
          <br />
          <span className="gradient-text">byte goes.</span>
        </h1>
        <p className={`c-secondary ${styles.heroSub} anim-fade-up`}>
          Open a linker map from any embedded toolchain and get a clear picture of flash and RAM in seconds.
        </p>
        <div className={`${styles.heroActions} anim-fade-up`}>
          <button type="button" className="btn btn-primary btn-lg" onClick={picker.open} disabled={busy}>
            Open a map file
          </button>
          <a className="link-chevron" href="#examples">
            Try an example
          </a>
        </div>
        <p className={`t-footnote c-secondary ${styles.heroHint} anim-fade-up`}>
          <Lock size={13} /> Or drop a .map file anywhere on this page. It is analyzed on your device; nothing is uploaded.
        </p>
      </section>

      {/* ── what is a map file: hand-lettered explanation beside the memory figure ── */}
      <section className="container" aria-labelledby="what-is-a-map">
        <div
          className={`${styles.stage} ${over ? styles.stageOver : ''}`}
          onDragOver={(e) => {
            e.preventDefault()
            setOver(true)
          }}
          onDragLeave={() => setOver(false)}
          onDrop={onDrop}
        >
          <div className={styles.stageText}>
            <h2 id="what-is-a-map" className={styles.stageTitle}>
              What is a map file?
            </h2>
            <HandNote
              bare
              flecks={false}
              label="A map file is the detailed report of a build, generally written at the final stage of linking, when every byte gets its address. Map files are classified as different formats depending on which linker produced them. Inside are the memory regions, sections and symbols, and how full flash and RAM really are."
              paragraphs={WHAT_IS_A_MAP}
            />
          </div>
          <div className={styles.heroDiagram}>
            {figure ? (
              <MemoryColumn
                variant="segments"
                bands={figure.bands}
                mode="balanced"
                height={440}
                width={200}
                labelWidth={250}
                addressDigits={figure.digits}
                animate={false}
                aria-label={`Memory segments of the ${figure.sample.device} example with their address ranges`}
              />
            ) : (
              <MemoryColumn variant="segments" bands={HERO_BANDS} mode="proportional" height={440} width={200} labelWidth={250} showSizes={false} animate={false} aria-label="Memory segments" />
            )}
            {figure && (
              <p className={styles.figureCaption}>
                Drawn live from a real map: {figure.sample.device} · {figure.sample.toolchain}.{' '}
                <button type="button" className={styles.captionLink} onClick={() => void openSample(figure.sample)} disabled={busy}>
                  Open it
                </button>
              </p>
            )}
          </div>
          <BrushFlecks className={styles.stageFlecks} />
        </div>
      </section>

      {/* ── where to find yours ── */}
      <section className={`container ${styles.findSection}`} aria-labelledby="find-map">
        <h3 id="find-map" className="t-title3">
          Where to find your map file
        </h3>
        <p className="t-callout c-secondary">Most IDEs write one on every build. Look for a file ending in .map next to your .elf or .hex.</p>
        <dl className={styles.findList}>
          {WHERE_TO_FIND.map((w) => (
            <div key={w.tool} className={styles.findRow}>
              <dt>{w.tool}</dt>
              <dd>
                <span className={styles.findHow}>{w.how}</span>
                <code className={styles.findCode}>{w.code}</code>
              </dd>
            </div>
          ))}
        </dl>
      </section>

      {/* ── examples ── */}
      <section id="examples" className={`band ${styles.section}`}>
        <div className="container">
          <div className={styles.sectionHead}>
            <h2 className="t-headline">Try a real-world map.</h2>
            <p className="t-body c-secondary">
              Real map files from public projects, from 8-bit PICs to multi-core radar SoCs. Pick one to explore.
            </p>
          </div>
          <div className={styles.samples}>
            {FEATURED_SAMPLES.map((s) => (
              <SampleCard key={s.id} s={s} onOpen={openSample} busy={busy} />
            ))}
          </div>
          {AVAILABLE_SAMPLES.length > FEATURED_SAMPLES.length && (
            <div className={styles.allToggle}>
              <button type="button" className="btn btn-secondary" onClick={() => setShowAll(!showAll)}>
                {showAll ? 'Show fewer' : `Show all ${AVAILABLE_SAMPLES.length} examples`}
              </button>
            </div>
          )}
          {showAll && (
            <div className={`${styles.allList} anim-fade-up`}>
              {grouped.map(([group, list]) => (
                <div key={group} className={styles.group}>
                  <h3 className={styles.groupTitle}>{list[0].toolchain.split('·')[0].trim()}</h3>
                  <ul>
                    {list.map((s) => (
                      <li key={s.id}>
                        <button type="button" className={styles.listItem} onClick={() => void openSample(s)} disabled={busy}>
                          <span className={styles.listDevice}>{s.device}</span>
                          <span className={styles.listTitle}>{s.title}</span>
                          <span className={styles.listTool}>{s.toolchain}</span>
                          <span className={styles.listSize}>{formatBytes(s.bytes)}</span>
                        </button>
                        <a className={styles.listSource} href={sourceUrl(s)} target="_blank" rel="noreferrer">
                          {s.repo} · {s.license}
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* ── toolchains ── */}
      <section className={styles.section}>
        <div className="container">
          <div className={styles.sectionHead}>
            <h2 className="t-headline">Every toolchain. Every architecture.</h2>
            <p className="t-body c-secondary">
              One analyzer for Arm, RISC-V, PIC, AVR, MSP430, DSPs and more. Harvard machines keep their separate program and data spaces.
            </p>
          </div>
          <ul className={styles.toolchains}>
            {TOOLCHAINS.map((t) => (
              <li key={t.name}>
                <span className={styles.toolName}>{t.name}</span>
                <span className={styles.toolDetail}>{t.detail}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* ── features ── */}
      <section className={`band ${styles.section}`}>
        <div className="container">
          <div className={styles.features}>
            {FEATURES.map((f) => (
              <div key={f.title} className={`card ${styles.feature}`}>
                <f.icon size={26} className={styles.featureIcon} />
                <h3 className="t-title3">{f.title}</h3>
                <p className="t-callout c-secondary">{f.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  )
}
