import { useMemo, useState } from 'react'
import { REGION_KIND_LABEL, type RegionUsage } from '../../../core/index.ts'
import { useDoc } from '../../store.ts'
import { MemoryColumn } from '../../components/MemoryColumn.tsx'
import { PageHeader } from '../../components/PageHeader.tsx'
import { SegmentedControl } from '../../components/SegmentedControl.tsx'
import { UsageBar } from '../../components/UsageBar.tsx'
import { DetailSheet } from '../../components/DetailSheet.tsx'
import { EmptyState } from '../../components/EmptyState.tsx'
import { describeKind, isSmallRegion, mergeTinyBands, regionBands, segmentBands, type Band, type ScaleMode } from '../../lib/bands.ts'
import { detailKey, type DetailTarget } from '../../lib/detail.ts'
import { kindFill, kindInk } from '../../lib/colors.ts'
import { formatBytes, formatHex, formatPercent, formatSize, spaceOf, usageLevel } from '../../lib/format.ts'
import styles from './MemoryView.module.css'

type Layout = 'segments' | 'regions'

const LAYOUTS = [
  { value: 'segments', label: 'Segments', title: 'Code, data, BSS, heap and stack with their address ranges' },
  { value: 'regions', label: 'Regions', title: 'Every memory region at its real addresses' },
] as const

const SCALES = [
  { value: 'proportional', label: 'Proportional', title: 'Band height proportional to size' },
  { value: 'balanced', label: 'Balanced', title: 'Square-root scale: small sections stay visible' },
  { value: 'uniform', label: 'Uniform', title: 'Equal height for every band' },
] as const

function regionHeight(bands: Band[], scale: ScaleMode): number {
  if (scale === 'uniform') return Math.max(380, Math.min(2400, bands.length * 30))
  return Math.max(420, Math.min(760, 300 + bands.length * 12))
}

function RegionCard({
  usage,
  scale,
  selectedKey,
  onSelect,
}: {
  usage: RegionUsage
  scale: ScaleMode
  selectedKey: string | null
  onSelect: (band: Band) => void
}) {
  const doc = useDoc()
  const { map } = doc
  const space = spaceOf(map, usage.region.space)
  const raw = regionBands(map, usage)
  const bands = mergeTinyBands(raw, 0.0015, usage.capacity || raw.reduce((s, b) => s + b.size, 0))
  const level = usageLevel(usage.percent)
  const end = usage.region.length > 0 ? usage.region.origin + usage.region.length : undefined
  const segments = Object.entries(usage.byKind)
    .filter(([, v]) => (v ?? 0) > 0)
    .map(([kind, value]) => ({ kind: kind as Band['kind'], value: value ?? 0 }))

  return (
    <article className={`card ${styles.regionCard}`}>
      <header className={styles.regionHead}>
        <div className={styles.regionTitleRow}>
          <h3 className={styles.regionName}>{usage.region.name}</h3>
          <span className="chip">{REGION_KIND_LABEL[usage.kind]}</span>
          {usage.region.synthetic && (
            <span className="chip" title="The map declares no memory regions; this one was inferred from section addresses.">
              Inferred
            </span>
          )}
        </div>
        <div className={`${styles.regionRange} mono`}>
          {formatHex(usage.region.origin, map.addressDigits)}
          {end !== undefined ? ` – ${formatHex(end - 1, map.addressDigits)}` : ''}
          {usage.region.attributes ? `  ·  ${usage.region.attributes}` : ''}
        </div>
        <div className={styles.regionStats}>
          <span className={`${styles.regionPercent} ${styles[`level-${level}`]}`}>{usage.percent === null ? '—' : formatPercent(usage.percent)}</span>
          <span className="c-secondary t-subhead">
            {formatSize(usage.used, space)} used
            {usage.capacity > 0 && !usage.region.synthetic ? ` of ${formatSize(usage.capacity, space)}` : ''}
          </span>
        </div>
        {usage.capacity > 0 && (
          <UsageBar segments={segments} total={usage.capacity} height={8} aria-label={`${usage.region.name} usage`} />
        )}
      </header>
      {bands.length === 0 ? (
        <p className="t-footnote c-secondary">Nothing is placed in this region.</p>
      ) : (
        <MemoryColumn
          variant="region"
          bands={bands}
          mode={scale}
          height={regionHeight(bands, scale)}
          width={210}
          space={space}
          addressDigits={map.addressDigits}
          total={usage.capacity || undefined}
          endAddress={end}
          selectedKey={selectedKey}
          onSelect={onSelect}
          aria-label={`Memory layout of region ${usage.region.name}`}
        />
      )}
    </article>
  )
}

export function MemoryView() {
  const doc = useDoc()
  const { map, analysis } = doc
  const [layout, setLayout] = useState<Layout>('segments')
  const [scale, setScale] = useState<ScaleMode>('balanced')
  const [showEmpty, setShowEmpty] = useState(false)
  const [detail, setDetail] = useState<DetailTarget | null>(null)
  const [selectedKey, setSelectedKey] = useState<string | null>(null)

  const tbBands = useMemo(() => segmentBands(map, analysis, doc.overrides), [map, analysis, doc.overrides])
  const tbTotal = tbBands.reduce((s, b) => s + b.bytes, 0)

  const regions = useMemo(() => {
    const rank = { flash: 0, rom: 1, eeprom: 2, ram: 3, external: 4, other: 5 } as const
    return [...analysis.regions].sort(
      (a, b) =>
        a.region.space.localeCompare(b.region.space) || rank[a.kind] - rank[b.kind] || a.region.origin - b.region.origin,
    )
  }, [analysis])
  const nonEmpty = regions.filter((r) => r.used > 0 || r.placements.length > 0)
  const shownRegions = showEmpty ? regions : nonEmpty
  const hiddenCount = regions.length - shownRegions.length
  const multiSpace = map.spaces.length > 1

  const select = (band: Band) => {
    setSelectedKey(band.key)
    if (band.section !== undefined) setDetail({ type: 'section', index: band.section })
    else if (band.kind !== 'free') setDetail({ type: 'kind', kind: band.kind })
  }

  return (
    <div className="container">
      <PageHeader
        eyebrow="Memory layout"
        title={layout === 'segments' ? 'Memory segments, with their addresses.' : 'Every region, byte for byte.'}
        subtitle={
          layout === 'segments'
            ? 'Code, constants, variables, heap and stack, each drawn where it sits in the address space with its start and end address and size, straight from the linker’s own numbers.'
            : 'Each memory region drawn at its real addresses, low addresses at the bottom. Hover a band for details, click it to see what is inside.'
        }
        actions={
          <>
            <SegmentedControl aria-label="Layout" options={LAYOUTS} value={layout} onChange={(v) => setLayout(v)} />
            <SegmentedControl aria-label="Scale" options={SCALES} value={scale} onChange={(v) => setScale(v)} />
          </>
        }
      />

      {layout === 'segments' ? (
        tbBands.length === 0 ? (
          <EmptyState title="No allocated sections">This map does not place anything in target memory.</EmptyState>
        ) : (
          <div className={`${styles.textbook} anim-fade-up`}>
            <div className={`card ${styles.diagramCard}`}>
              <MemoryColumn
                variant="segments"
                bands={tbBands}
                mode={scale}
                height={scale === 'uniform' ? Math.max(480, tbBands.length * 64) : 600}
                width={260}
                total={tbTotal}
                selectedKey={selectedKey}
                onSelect={select}
                addressDigits={map.addressDigits}
                spaceNames={map.spaces.length > 1 ? Object.fromEntries(map.spaces.map((sp) => [sp.id, sp.name])) : undefined}
                aria-label="Memory segments of the program with their address ranges"
              />
            </div>
            <ol className={styles.segments}>
              {[...tbBands].reverse().map((b) => (
                <li key={b.key}>
                  <button
                    type="button"
                    className={styles.segment}
                    onClick={() => select(b)}
                    disabled={b.kind === 'free'}
                    aria-label={`${b.label}: ${formatBytes(b.bytes)}`}
                  >
                    <span className={styles.segmentSwatch} style={{ background: kindFill(b.kind), borderColor: kindInk(b.kind) }} />
                    <span className={styles.segmentText}>
                      <span className={styles.segmentTitle}>
                        {b.label}
                        <span className={`${styles.segmentSize} num`}>{formatBytes(b.bytes)}</span>
                      </span>
                      <span className={styles.segmentDesc}>{describeKind(b.kind)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          </div>
        )
      ) : (
        <>
          {regions.length > nonEmpty.length && (
            <div className={styles.toolbar}>
              <label className={styles.toggle}>
                <input type="checkbox" checked={showEmpty} onChange={(e) => setShowEmpty(e.target.checked)} />
                Show empty regions
              </label>
              {hiddenCount > 0 && <span className="t-footnote c-secondary">{hiddenCount} empty hidden</span>}
            </div>
          )}
          {map.spaces.map((sp) => {
            const inSpace = shownRegions.filter((r) => r.region.space === sp.id)
            const list = inSpace.filter((r) => !isSmallRegion(r.region.length, r.region.synthetic))
            const small = inSpace.filter((r) => isSmallRegion(r.region.length, r.region.synthetic))
            if (!inSpace.length) return null
            return (
              <section key={sp.id} className={styles.spaceGroup}>
                {multiSpace && (
                  <h2 className="t-title3">
                    {sp.name}
                    {sp.bytesPerUnit !== 1 && <span className="c-secondary t-callout"> · sizes in {sp.unit}s</span>}
                  </h2>
                )}
                <div className={styles.regionGrid}>
                  {list.map((u) => (
                    <RegionCard key={u.region.name + u.region.origin} usage={u} scale={scale} selectedKey={selectedKey} onSelect={select} />
                  ))}
                </div>
                {small.length > 0 && (
                  <div className={`card ${styles.smallCard}`}>
                    <h3 className={styles.smallTitle}>Small regions</h3>
                    <p className="t-footnote c-secondary">Configuration words, vector slots and other regions of a few {sp.unit}s.</p>
                    <ul className={styles.smallList}>
                      {small.map((u) => {
                        const first = u.placements[0]
                        return (
                          <li key={u.region.name + u.region.origin}>
                            <button
                              type="button"
                              className={styles.smallRow}
                              disabled={!first}
                              onClick={() => first && setDetail({ type: 'section', index: first.section })}
                            >
                              <span className={styles.smallName}>{u.region.name}</span>
                              <span className="mono c-secondary">{formatHex(u.region.origin, map.addressDigits)}</span>
                              <span className={styles.smallContents}>{u.placements.map((p) => p.name).join(', ') || '—'}</span>
                              <span className="num c-secondary">
                                {formatSize(u.used, spaceOf(map, u.region.space))} / {formatSize(u.capacity, spaceOf(map, u.region.space))}
                              </span>
                            </button>
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                )}
              </section>
            )
          })}
        </>
      )}

      <DetailSheet key={detailKey(detail)} target={detail} onClose={() => setDetail(null)} />
    </div>
  )
}
