import { useDeferredValue, useMemo, useState, type DragEvent } from 'react'
import { ArrowRight, GitCompareArrows, X } from 'lucide-react'
import { diffMaps, type DiffEntry } from '../../../core/index.ts'
import { useApp, useDoc } from '../../store.ts'
import { PageHeader } from '../../components/PageHeader.tsx'
import { SearchField } from '../../components/SearchField.tsx'
import { SegmentedControl } from '../../components/SegmentedControl.tsx'
import { EmptyState } from '../../components/EmptyState.tsx'
import { AVAILABLE_SAMPLES, loadSample, sampleFileName } from '../../samples.ts'
import { useFilePicker } from '../../lib/useFilePicker.tsx'
import { formatBytes, formatDelta, formatInt, formatPercent, formatSize, spaceOf } from '../../lib/format.ts'
import styles from './CompareView.module.css'

type Tab = 'sections' | 'symbols' | 'modules'

const TABS = [
  { value: 'sections', label: 'Sections' },
  { value: 'symbols', label: 'Symbols' },
  { value: 'modules', label: 'Modules' },
] as const

const LIMIT = 500

function Delta({ n, unit }: { n: number; unit?: (n: number) => string }) {
  const cls = n > 0 ? styles.up : n < 0 ? styles.down : styles.same
  return <span className={`${cls} num`}>{n === 0 ? '—' : unit ? (n > 0 ? '+' : '−') + unit(Math.abs(n)) : formatDelta(n)}</span>
}

function BaselinePicker() {
  const openFile = useApp((s) => s.openFile)
  const openText = useApp((s) => s.openText)
  const doc = useDoc()
  const picker = useFilePicker((f) => void openFile(f, 'baseline'), 'baseline')
  const [over, setOver] = useState(false)
  const related = AVAILABLE_SAMPLES.filter((s) => s.id !== doc.sampleId && s.format === doc.map.format.id).slice(0, 6)

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    ;(e.nativeEvent as globalThis.DragEvent & { mapscopeHandled?: boolean }).mapscopeHandled = true
    setOver(false)
    const f = e.dataTransfer.files?.[0]
    if (f) void openFile(f, 'baseline')
  }

  return (
    <div
      className={`card ${styles.picker} ${over ? styles.pickerOver : ''}`}
      onDragOver={(e) => {
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
    >
      {picker.input}
      <GitCompareArrows size={34} className={styles.pickerIcon} />
      <h2 className="t-title2">Compare with another build.</h2>
      <p className="t-body c-secondary">
        Drop the map of a previous build here, or choose it from your computer. <strong>{doc.fileName}</strong> is compared against it as the newer build.
      </p>
      <button type="button" className="btn btn-primary" onClick={picker.open}>
        Choose baseline map…
      </button>
      {related.length > 0 && (
        <div className={styles.related}>
          <div className="t-footnote c-secondary">Or try it with another example from the same toolchain:</div>
          <div className={styles.relatedList}>
            {related.map((s) => (
              <button
                key={s.id}
                type="button"
                className="chip"
                onClick={async () => openText(await loadSample(s), sampleFileName(s), 'baseline', s.id)}
              >
                {s.device} · {s.title}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function DiffTable({ entries, sizeOf }: { entries: DiffEntry[]; sizeOf: (n: number) => string }) {
  const [query, setQuery] = useState('')
  const deferred = useDeferredValue(query)
  const [changedOnly, setChangedOnly] = useState(true)
  const rows = useMemo(() => {
    const q = deferred.trim().toLowerCase()
    return entries.filter((e) => (!changedOnly || e.status !== 'same') && (!q || e.name.toLowerCase().includes(q) || (e.detail ?? '').toLowerCase().includes(q)))
  }, [entries, deferred, changedOnly])
  const counts = useMemo(() => {
    const c = { added: 0, removed: 0, changed: 0, same: 0 }
    for (const e of entries) c[e.status]++
    return c
  }, [entries])

  return (
    <>
      <div className={styles.toolbar}>
        <SearchField value={query} onChange={setQuery} placeholder="Filter" />
        <label className={styles.toggle}>
          <input type="checkbox" checked={changedOnly} onChange={(e) => setChangedOnly(e.target.checked)} />
          Changed only
        </label>
        <span className="t-footnote c-secondary">
          {formatInt(counts.changed)} changed · {formatInt(counts.added)} added · {formatInt(counts.removed)} removed · {formatInt(counts.same)} unchanged
        </span>
      </div>
      {rows.length === 0 ? (
        <EmptyState title="No differences">Nothing matches — the two builds agree here.</EmptyState>
      ) : (
        <div className={`card ${styles.tableCard}`}>
          <div className={styles.tableWrap}>
            <table className="table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th className="r">Before</th>
                  <th className="r">After</th>
                  <th className="r">Change</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, LIMIT).map((e) => (
                  <tr key={e.key}>
                    <td className={styles.nameCell}>
                      <span className={styles.name}>{e.name}</span>
                      {e.detail && <span className={styles.detail}>{e.detail}</span>}
                    </td>
                    <td className="r num c-secondary">{e.before === null ? '—' : sizeOf(e.before)}</td>
                    <td className="r num">{e.after === null ? '—' : sizeOf(e.after)}</td>
                    <td className="r">
                      <Delta n={e.delta} unit={sizeOf} />
                    </td>
                    <td>
                      {e.status === 'added' && <span className="chip chip-accent">New</span>}
                      {e.status === 'removed' && <span className="chip">Removed</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length > LIMIT && <div className={styles.footer}>Showing {LIMIT} of {formatInt(rows.length)} — filter to narrow down.</div>}
        </div>
      )}
    </>
  )
}

export function CompareView() {
  const doc = useDoc()
  const baseline = useApp((s) => s.baseline)
  const clearBaseline = useApp((s) => s.clearBaseline)
  const [tab, setTab] = useState<Tab>('sections')

  const diff = useMemo(
    () => (baseline ? diffMaps(baseline.map, baseline.analysis, doc.map, doc.analysis) : null),
    [baseline, doc],
  )

  if (!baseline || !diff) {
    return (
      <div className="container">
        <PageHeader eyebrow="Compare" title="What did that change cost?" subtitle="Load an earlier build of the same firmware to see how flash, RAM, sections and symbols moved." />
        <BaselinePicker />
      </div>
    )
  }

  const space = spaceOf(doc.map, undefined)
  const sizeOf = (n: number) => formatSize(n, space)
  const { before, after } = diff.size
  const tiles: Array<[string, number, number]> = [
    ['Non-volatile', before.rom, after.rom],
    ['RAM', before.ram, after.ram],
    ['text', before.text, after.text],
    ['data', before.data, after.data],
    ['bss', before.bss, after.bss],
  ]

  return (
    <div className="container">
      <PageHeader
        eyebrow="Compare"
        title="What did that change cost?"
        subtitle={
          <span className={styles.files}>
            <span>{baseline.fileName}</span>
            <ArrowRight size={16} />
            <strong>{doc.fileName}</strong>
          </span>
        }
        actions={
          <button type="button" className="btn btn-secondary" onClick={clearBaseline}>
            <X size={14} /> Remove baseline
          </button>
        }
      />

      <div className={styles.tiles}>
        {tiles.map(([label, b, a]) => (
          <div key={label} className={styles.tile}>
            <div className={styles.tileLabel}>{label}</div>
            <div className={styles.tileValue}>
              <Delta n={a - b} unit={formatBytes} />
            </div>
            <div className={styles.tileDetail}>
              {formatBytes(b)} → {formatBytes(a)}
            </div>
          </div>
        ))}
      </div>

      <section className={styles.regions}>
        <h2 className="t-title3">Regions</h2>
        <div className={styles.regionList}>
          {diff.regions.map((r) => {
            const cap = r.after?.capacity || r.before?.capacity || 0
            const pb = cap ? ((r.before?.used ?? 0) / cap) * 100 : 0
            const pa = cap ? ((r.after?.used ?? 0) / cap) * 100 : 0
            return (
              <div key={r.name} className={styles.regionRow}>
                <div className={styles.regionName}>{r.name}</div>
                <div className={styles.bars}>
                  <div className={styles.barTrack} title={`Before: ${formatPercent(pb)}`}>
                    <span className={styles.barBefore} style={{ width: `${Math.min(100, pb)}%` }} />
                  </div>
                  <div className={styles.barTrack} title={`After: ${formatPercent(pa)}`}>
                    <span className={styles.barAfter} style={{ width: `${Math.min(100, pa)}%` }} />
                  </div>
                </div>
                <div className={`${styles.regionNums} num`}>
                  {r.before ? sizeOf(r.before.used) : '—'} → {r.after ? sizeOf(r.after.used) : '—'}
                  {cap > 0 && <span className="c-tertiary"> of {sizeOf(cap)}</span>}
                </div>
                <div className={styles.regionDelta}>
                  <Delta n={r.delta} unit={sizeOf} />
                </div>
              </div>
            )
          })}
        </div>
      </section>

      <div className={styles.tabs}>
        <SegmentedControl aria-label="Compare" options={TABS} value={tab} onChange={setTab} />
      </div>
      <DiffTable key={tab} entries={diff[tab]} sizeOf={tab === 'modules' ? formatBytes : sizeOf} />
    </div>
  )
}
