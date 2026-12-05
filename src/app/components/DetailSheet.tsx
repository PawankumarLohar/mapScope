/**
 * Inspector sheet for a section (facts, kind override, contents, symbols) or
 * for a memory kind (all sections that contribute to it).
 */
import { useMemo, useState } from 'react'
import { ChevronLeft } from 'lucide-react'
import { KIND_INFO, SECTION_KINDS, effectiveSection, sectionRuns, type SectionKind } from '../../core/index.ts'
import { useApp, useDoc, type MapDocument } from '../store.ts'
import { describeKind } from '../lib/bands.ts'
import type { DetailTarget } from '../lib/detail.ts'
import { kindInk, kindLabel } from '../lib/colors.ts'
import { fileName, formatHex, formatInt, formatSize, formatSizeExact, spaceOf } from '../lib/format.ts'
import { Sheet } from './Sheet.tsx'
import styles from './DetailSheet.module.css'

const LIST_LIMIT = 250

function SectionDetail({ doc, index }: { doc: MapDocument; index: number }) {
  const setSectionOverride = useApp((s) => s.setSectionOverride)
  const { map, overrides } = doc
  const s = map.sections[index]
  const eff = effectiveSection(map, index, overrides)
  const space = spaceOf(map, s.space)
  const digits = map.addressDigits
  const runs = useMemo(() => sectionRuns(map, index, overrides), [map, index, overrides])

  const contributions = useMemo(
    () =>
      s.contributions
        .map((c, i) => ({ c, i }))
        .filter(({ c }) => c.size > 0)
        .sort((a, b) => b.c.size - a.c.size),
    [s],
  )
  const symbols = useMemo(
    () =>
      map.symbols
        .filter((y) => y.section === index && !y.linkerGenerated)
        .sort((a, b) => (b.size ?? 0) - (a.size ?? 0) || a.address - b.address),
    [map, index],
  )
  const maxContribution = contributions[0]?.c.size ?? 1

  return (
    <div className={styles.detail}>
      <dl className={styles.facts}>
        <dt>Kind</dt>
        <dd>
          <select
            className={`input ${styles.kindSelect}`}
            value={eff.kind}
            aria-label="Classify section as"
            onChange={(e) => {
              const kind = e.target.value as SectionKind
              setSectionOverride(index, kind === s.kind ? null : { kind })
            }}
          >
            {SECTION_KINDS.map((k) => (
              <option key={k} value={k}>
                {KIND_INFO[k].label}
              </option>
            ))}
          </select>
          {eff.overridden && <span className="chip chip-accent">Overridden</span>}
        </dd>
        <dt>Allocation</dt>
        <dd>{eff.alloc === 'load' ? 'Loaded (occupies image)' : eff.alloc === 'nobits' ? 'Reserved (no image bytes)' : 'Not allocated'}</dd>
        <dt>Address</dt>
        <dd className="mono">
          {formatHex(s.address, digits)} – {formatHex(s.address + Math.max(s.size, 1) - 1, digits)}
        </dd>
        <dt>Size</dt>
        <dd>{formatSizeExact(s.size, space)}</dd>
        {s.region && (
          <>
            <dt>Region</dt>
            <dd>{s.region}</dd>
          </>
        )}
        {s.loadAddress !== undefined && s.loadAddress !== s.address && (
          <>
            <dt>Load address</dt>
            <dd className="mono">
              {formatHex(s.loadAddress, digits)}
              {s.loadRegion ? ` (${s.loadRegion})` : ''}
            </dd>
          </>
        )}
        {s.attributes && (
          <>
            <dt>Attributes</dt>
            <dd className="mono">{s.attributes}</dd>
          </>
        )}
        {s.group && (
          <>
            <dt>Group</dt>
            <dd>{s.group}</dd>
          </>
        )}
      </dl>

      {runs.length > 1 && (
        <section className={styles.block}>
          <h3 className={styles.blockTitle}>Composition</h3>
          <ul className={styles.runs}>
            {runs.map((r, i) => (
              <li key={i}>
                <span className={styles.dot} style={{ background: kindInk(r.kind) }} />
                <span>{kindLabel(r.kind)}</span>
                <span className="mono c-secondary">{formatHex(r.start, digits)}</span>
                <span className="num">{formatSize(r.size, space)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className={styles.block}>
        <h3 className={styles.blockTitle}>
          Contents <span className={styles.count}>{formatInt(contributions.length)}</span>
        </h3>
        {contributions.length === 0 ? (
          <p className="t-footnote c-secondary">The map lists no input sections for this output section.</p>
        ) : (
          <ul className={styles.list}>
            {contributions.slice(0, LIST_LIMIT).map(({ c, i }) => (
              <li key={i} className={styles.row}>
                <div className={styles.rowMain}>
                  <span className={styles.rowName} title={c.name}>
                    {c.fill ? 'alignment padding' : c.name}
                  </span>
                  <span className={styles.rowSub} title={c.object}>
                    {c.library ? `${fileName(c.library)} · ` : ''}
                    {c.object ? fileName(c.object) : c.linkerGenerated ? 'linker' : ''}
                  </span>
                </div>
                <span className={`${styles.rowSize} num`}>{formatSize(c.size, space)}</span>
                <span className={styles.rowBar}>
                  <span style={{ width: `${Math.max(2, (c.size / maxContribution) * 100)}%`, background: kindInk(c.kind ?? eff.kind) }} />
                </span>
              </li>
            ))}
          </ul>
        )}
        {contributions.length > LIST_LIMIT && <p className="t-footnote c-secondary">and {formatInt(contributions.length - LIST_LIMIT)} more…</p>}
      </section>

      <section className={styles.block}>
        <h3 className={styles.blockTitle}>
          Symbols <span className={styles.count}>{formatInt(symbols.length)}</span>
        </h3>
        {symbols.length === 0 ? (
          <p className="t-footnote c-secondary">No symbols are listed for this section.</p>
        ) : (
          <ul className={styles.list}>
            {symbols.slice(0, LIST_LIMIT).map((y, i) => (
              <li key={i} className={styles.row}>
                <div className={styles.rowMain}>
                  <span className={styles.rowName} title={y.name}>
                    {y.name}
                  </span>
                  <span className={`${styles.rowSub} mono`}>{formatHex(y.address, digits)}</span>
                </div>
                <span className={`${styles.rowSize} num`}>{y.size !== undefined ? formatSize(y.size, space) : '—'}</span>
              </li>
            ))}
          </ul>
        )}
        {symbols.length > LIST_LIMIT && <p className="t-footnote c-secondary">and {formatInt(symbols.length - LIST_LIMIT)} more…</p>}
      </section>
    </div>
  )
}

function KindDetail({ doc, kind, onOpen }: { doc: MapDocument; kind: SectionKind; onOpen: (index: number) => void }) {
  const { map, overrides } = doc
  const rows = useMemo(() => {
    const out: Array<{ index: number; size: number }> = []
    map.sections.forEach((s, i) => {
      if (s.size <= 0) return
      let size = 0
      for (const r of sectionRuns(map, i, overrides)) if (r.kind === kind) size += r.size
      if (size > 0) out.push({ index: i, size })
    })
    return out.sort((a, b) => b.size - a.size)
  }, [map, overrides, kind])
  const max = rows[0]?.size ?? 1

  return (
    <div className={styles.detail}>
      <p className="t-callout c-secondary">{describeKind(kind)}</p>
      <section className={styles.block}>
        <h3 className={styles.blockTitle}>
          Sections <span className={styles.count}>{formatInt(rows.length)}</span>
        </h3>
        <ul className={styles.list}>
          {rows.slice(0, LIST_LIMIT).map(({ index, size }) => {
            const s = map.sections[index]
            return (
              <li key={index}>
                <button type="button" className={`${styles.row} ${styles.rowButton}`} onClick={() => onOpen(index)}>
                  <div className={styles.rowMain}>
                    <span className={styles.rowName}>{s.name}</span>
                    <span className={`${styles.rowSub} mono`}>
                      {formatHex(s.address, map.addressDigits)}
                      {s.region ? ` · ${s.region}` : ''}
                    </span>
                  </div>
                  <span className={`${styles.rowSize} num`}>{formatSize(size, spaceOf(map, s.space))}</span>
                  <span className={styles.rowBar}>
                    <span style={{ width: `${Math.max(2, (size / max) * 100)}%`, background: kindInk(kind) }} />
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </section>
    </div>
  )
}

/** Sheet with simple back-navigation (kind → section). Mount with key={detailKey(target)}. */
export function DetailSheet({ target, onClose }: { target: DetailTarget | null; onClose: () => void }) {
  const doc = useDoc()
  const [stack, setStack] = useState<DetailTarget[]>(target ? [target] : [])
  const current = stack[stack.length - 1]
  if (!current) return null
  const back = stack.length > 1 ? () => setStack(stack.slice(0, -1)) : null

  let title: string
  let subtitle: string
  let accent: string
  if (current.type === 'section') {
    const s = doc.map.sections[current.index]
    const eff = effectiveSection(doc.map, current.index, doc.overrides)
    title = s.name
    subtitle = `${KIND_INFO[eff.kind].label} · ${formatSize(s.size, spaceOf(doc.map, s.space))}${s.region ? ` · ${s.region}` : ''}`
    accent = kindInk(eff.kind)
  } else {
    title = kindLabel(current.kind, true)
    subtitle = 'Memory segment'
    accent = kindInk(current.kind)
  }

  return (
    <Sheet open onClose={onClose} title={title} subtitle={subtitle} accent={accent}>
      {back && (
        <button type="button" className={`btn btn-plain ${styles.back}`} onClick={back}>
          <ChevronLeft size={16} /> Back
        </button>
      )}
      {current.type === 'section' ? (
        <SectionDetail doc={doc} index={current.index} />
      ) : (
        <KindDetail doc={doc} kind={current.kind} onOpen={(index) => setStack([...stack, { type: 'section', index }])} />
      )}
    </Sheet>
  )
}
