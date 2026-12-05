import { useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2, ChevronRight, XCircle } from 'lucide-react'
import { REGION_KIND_LABEL, type RegionUsage } from '../../../core/index.ts'
import { useApp, useDoc } from '../../store.ts'
import { MemoryColumn } from '../../components/MemoryColumn.tsx'
import { UsageBar } from '../../components/UsageBar.tsx'
import { DetailSheet } from '../../components/DetailSheet.tsx'
import { isSmallRegion, segmentBands, type Band } from '../../lib/bands.ts'
import { detailKey, type DetailTarget } from '../../lib/detail.ts'
import { kindFill, kindInk } from '../../lib/colors.ts'
import { fileName, formatBytes, formatInt, formatPercent, formatSize, formatSizeExact, spaceOf, usageLevel } from '../../lib/format.ts'
import styles from './OverviewView.module.css'

const NON_VOLATILE = new Set(['flash', 'rom', 'eeprom'])

function Stat({ label, value, detail, level }: { label: string; value: string; detail?: string; level?: string }) {
  return (
    <div className={styles.stat}>
      <div className={styles.statLabel}>{label}</div>
      <div className={`${styles.statValue} ${level ? styles[`level-${level}`] : ''}`}>{value}</div>
      {detail && <div className={styles.statDetail}>{detail}</div>}
    </div>
  )
}

function RegionTile({ u, onOpen }: { u: RegionUsage; onOpen: () => void }) {
  const doc = useDoc()
  const space = spaceOf(doc.map, u.region.space)
  const level = usageLevel(u.percent)
  const segments = Object.entries(u.byKind)
    .filter(([, v]) => (v ?? 0) > 0)
    .map(([kind, value]) => ({ kind: kind as Band['kind'], value: value ?? 0 }))
  const known = u.capacity > 0 && !u.region.synthetic
  return (
    <button type="button" className={`card card-hover ${styles.region}`} onClick={onOpen}>
      <div className={styles.regionTop}>
        <span className={styles.regionName}>{u.region.name}</span>
        <span className={styles.regionKind}>{REGION_KIND_LABEL[u.kind]}</span>
      </div>
      <div className={`${styles.regionPercent} ${styles[`level-${level}`]}`}>{known ? formatPercent(u.percent) : formatSize(u.used, space)}</div>
      <div className={styles.regionUsed}>
        {known ? `${formatSize(u.used, space)} of ${formatSize(u.capacity, space)}` : 'Capacity not stated in the map'}
      </div>
      <UsageBar segments={segments} total={known ? u.capacity : Math.max(u.used, 1)} height={6} aria-label={`${u.region.name} usage`} />
      {known && u.free !== null && <div className={styles.regionFree}>{formatSize(u.free, space)} free</div>}
    </button>
  )
}

export function OverviewView() {
  const doc = useDoc()
  const setView = useApp((s) => s.setView)
  const { map, analysis } = doc
  const [detail, setDetail] = useState<DetailTarget | null>(null)
  const [showWarnings, setShowWarnings] = useState(false)

  const bands = useMemo(() => segmentBands(map, analysis, doc.overrides), [map, analysis, doc.overrides])
  const bandTotal = bands.reduce((s, b) => s + b.bytes, 0)

  const listed = analysis.regions.filter((r) => r.used > 0 || (r.capacity > 0 && !r.region.synthetic))
  const regions = listed.filter((r) => !isSmallRegion(r.region.length, r.region.synthetic))
  const smallCount = listed.length - regions.length
  const capacity = (pred: (r: RegionUsage) => boolean) => {
    let total = 0
    let known = true
    for (const r of analysis.regions.filter(pred)) {
      if (r.region.synthetic || !(r.capacity > 0)) known = false
      else total += r.capacity * (spaceOf(map, r.region.space)?.bytesPerUnit ?? 1)
    }
    return known && total > 0 ? total : null
  }
  const romCap = capacity((r) => NON_VOLATILE.has(r.kind) && r.kind !== 'eeprom')
  const ramCap = capacity((r) => r.kind === 'ram')
  const { size } = analysis
  const romPct = romCap ? (size.rom / romCap) * 100 : null
  const ramPct = ramCap ? (size.ram / ramCap) * 100 : null

  const topSymbols = useMemo(
    () =>
      map.symbols
        .filter((s) => (s.size ?? 0) > 0 && !s.linkerGenerated)
        .sort((a, b) => (b.size ?? 0) - (a.size ?? 0))
        .slice(0, 8),
    [map],
  )
  const topModules = useMemo(
    () =>
      analysis.modules
        .filter((m) => !m.object.startsWith('('))
        .sort((a, b) => b.total - a.total)
        .slice(0, 8),
    [analysis],
  )
  const maxSym = topSymbols[0]?.size ?? 1
  const maxMod = topModules[0]?.total ?? 1

  const t = map.target
  const facts = [t?.archName ?? t?.arch, t?.device, [map.format.name, map.format.version].filter(Boolean).join(' ')].filter(Boolean)

  const onBand = (b: Band) => {
    if (b.kind !== 'free') setDetail({ type: 'kind', kind: b.kind })
  }

  return (
    <div className={styles.overview}>
      {/* ── header ── */}
      <section className={`container ${styles.head} anim-fade-up`}>
        <div className="t-eyebrow">{facts.join('  ·  ')}</div>
        <h1 className={`t-title1 ${styles.title}`}>{map.target?.output ? fileName(map.target.output) : doc.fileName}</h1>
        <p className="t-callout c-secondary">
          {formatInt(map.sections.length)} sections · {formatInt(map.symbols.length)} symbols · {formatInt(analysis.modules.length)} modules ·{' '}
          {formatBytes(map.source.bytes)} map parsed in {formatInt(doc.parseMs)} ms
        </p>
        <div className={styles.stats}>
          <Stat
            label="Non-volatile"
            value={formatBytes(size.rom)}
            detail={romCap ? `${formatPercent(romPct)} of ${formatBytes(romCap)}` : 'Code + constants + init data'}
            level={romCap ? usageLevel(romPct) : undefined}
          />
          <Stat
            label="RAM"
            value={formatBytes(size.ram)}
            detail={ramCap ? `${formatPercent(ramPct)} of ${formatBytes(ramCap)}` : 'Data + BSS + heap + stack'}
            level={ramCap ? usageLevel(ramPct) : undefined}
          />
          <Stat label="text" value={formatInt(size.text)} detail="bytes · code & read-only" />
          <Stat label="data" value={formatInt(size.data)} detail="bytes · initialized" />
          <Stat label="bss" value={formatInt(size.bss)} detail="bytes · zeroed & reserved" />
        </div>
      </section>

      {/* ── regions ── */}
      {regions.length > 0 && (
        <section className={`container ${styles.block}`}>
          <div className={styles.blockHead}>
            <h2 className="t-title2">Memory regions</h2>
            <button type="button" className="link-chevron" onClick={() => setView('memory')}>
              Memory map
            </button>
          </div>
          <div className={styles.regions}>
            {regions.map((u) => (
              <RegionTile key={u.region.name + u.region.origin} u={u} onOpen={() => setView('memory')} />
            ))}
          </div>
          {smallCount > 0 && (
            <p className={`t-footnote c-secondary ${styles.smallNote}`}>
              Plus {smallCount} small region{smallCount === 1 ? '' : 's'} (configuration words, vector slots) — listed on the Memory page.
            </p>
          )}
        </section>
      )}

      {/* ── memory segments + breakdown ── */}
      {bands.length > 0 && (
        <section className={`band ${styles.bandSection}`}>
          <div className={`container ${styles.layout}`}>
            <div className={styles.layoutText}>
              <h2 className="t-headline">Memory at a glance.</h2>
              <p className="t-body c-secondary">
                The whole program as one memory column, each segment at its place in the address space with its start and end address.
                Click a segment to see the sections in it.
              </p>
              <ul className={styles.breakdown}>
                {[...bands].reverse().map((b) => (
                  <li key={b.key}>
                    <button type="button" className={styles.breakRow} onClick={() => onBand(b)} disabled={b.kind === 'free'}>
                      <span className={styles.breakSwatch} style={{ background: kindFill(b.kind), borderColor: kindInk(b.kind) }} />
                      <span className={styles.breakLabel}>{b.label}</span>
                      <span className={`${styles.breakValue} num`}>{formatBytes(b.bytes)}</span>
                      <span className={`${styles.breakPct} num`}>{formatPercent((b.bytes / Math.max(1, bandTotal)) * 100)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
            <div className={`card ${styles.diagram}`}>
              <MemoryColumn
                variant="segments"
                bands={bands}
                mode="balanced"
                height={500}
                width={230}
                total={bandTotal}
                onSelect={onBand}
                addressDigits={map.addressDigits}
                spaceNames={map.spaces.length > 1 ? Object.fromEntries(map.spaces.map((sp) => [sp.id, sp.name])) : undefined}
                aria-label="Memory segments with their address ranges"
              />
            </div>
          </div>
        </section>
      )}

      {/* ── largest symbols & modules ── */}
      <section className={`container ${styles.block}`}>
        <div className={styles.twoCol}>
          <div className="card">
            <div className={styles.listHead}>
              <h2 className="t-title3">Largest symbols</h2>
              <button type="button" className="link-chevron" onClick={() => setView('symbols')}>
                All symbols
              </button>
            </div>
            {topSymbols.length === 0 ? (
              <p className="t-callout c-secondary">This map lists no symbol sizes.</p>
            ) : (
              <ol className={styles.top}>
                {topSymbols.map((s, i) => {
                  const sec = s.section !== undefined ? map.sections[s.section] : undefined
                  return (
                    <li key={i}>
                      <button
                        type="button"
                        className={styles.topRow}
                        onClick={() => s.section !== undefined && setDetail({ type: 'section', index: s.section })}
                      >
                        <span className={styles.topName} title={s.name}>
                          {s.name}
                        </span>
                        <span className={`${styles.topValue} num`}>{formatSize(s.size ?? 0, spaceOf(map, s.space ?? sec?.space))}</span>
                        <span className={styles.topSub}>
                          {sec?.name ?? ''}
                          {s.object ? ` · ${fileName(s.object)}` : ''}
                        </span>
                        <span className={styles.topBar}>
                          <span style={{ width: `${((s.size ?? 0) / maxSym) * 100}%`, background: kindInk(sec?.kind ?? 'other') }} />
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ol>
            )}
          </div>
          <div className="card">
            <div className={styles.listHead}>
              <h2 className="t-title3">Largest modules</h2>
              <button type="button" className="link-chevron" onClick={() => setView('modules')}>
                All modules
              </button>
            </div>
            {topModules.length === 0 ? (
              <p className="t-callout c-secondary">This map does not attribute sections to object files.</p>
            ) : (
              <ol className={styles.top}>
                {topModules.map((m) => (
                  <li key={m.object}>
                    <div className={styles.topRow}>
                      <span className={styles.topName} title={m.object}>
                        {m.name}
                      </span>
                      <span className={`${styles.topValue} num`}>{formatBytes(m.total)}</span>
                      <span className={styles.topSub}>
                        {m.library ? fileName(m.library) : 'application'} · ROM {formatBytes(m.rom)} · RAM {formatBytes(m.ram)}
                      </span>
                      <span className={styles.topBar}>
                        <span style={{ width: `${(m.total / maxMod) * 100}%`, background: 'var(--accent)' }} />
                      </span>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      </section>

      {/* ── checks & warnings ── */}
      {(analysis.checks.length > 0 || map.warnings.length > 0) && (
        <section className={`container ${styles.block}`}>
          <div className={styles.twoCol}>
            {analysis.checks.length > 0 && (
              <div className="card">
                <h2 className={`t-title3 ${styles.cardTitle}`}>Checked against the toolchain</h2>
                <p className="t-footnote c-secondary">Totals printed by the linker, recomputed from the parsed sections.</p>
                <ul className={styles.checks}>
                  {analysis.checks.map((c) => (
                    <li key={c.key} className={styles.check}>
                      {c.ok ? <CheckCircle2 size={18} className={styles.ok} /> : <XCircle size={18} className={styles.bad} />}
                      <span className={styles.checkLabel}>{c.label}</span>
                      <span className={`${styles.checkValue} num`} title={c.note}>
                        {c.ok
                          ? formatSizeExact(c.reported, c.unit === 'byte' ? undefined : { id: '', name: '', unit: c.unit, bytesPerUnit: 1 })
                          : `${formatInt(c.reported)} reported · ${formatInt(c.computed)} computed`}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {map.warnings.length > 0 && (
              <div className="card">
                <h2 className={`t-title3 ${styles.cardTitle}`}>
                  <AlertTriangle size={18} className={styles.warnIcon} /> Notes from the parser
                </h2>
                <ul className={styles.warnings}>
                  {(showWarnings ? map.warnings : map.warnings.slice(0, 4)).map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
                {map.warnings.length > 4 && (
                  <button type="button" className="btn btn-plain" onClick={() => setShowWarnings(!showWarnings)}>
                    {showWarnings ? 'Show fewer' : `Show all ${map.warnings.length}`} <ChevronRight size={14} />
                  </button>
                )}
              </div>
            )}
          </div>
        </section>
      )}

      <DetailSheet key={detailKey(detail)} target={detail} onClose={() => setDetail(null)} />
    </div>
  )
}
