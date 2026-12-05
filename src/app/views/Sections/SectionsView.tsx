import { useDeferredValue, useMemo, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { KIND_INFO, REGION_KIND_LABEL, SECTION_KINDS, effectiveSection, type RegionKind, type SectionKind } from '../../../core/index.ts'
import { useApp, useDoc } from '../../store.ts'
import { PageHeader } from '../../components/PageHeader.tsx'
import { SearchField } from '../../components/SearchField.tsx'
import { SortTh } from '../../components/SortTh.tsx'
import { DetailSheet } from '../../components/DetailSheet.tsx'
import { EmptyState } from '../../components/EmptyState.tsx'
import { detailKey, type DetailTarget } from '../../lib/detail.ts'
import { kindInk } from '../../lib/colors.ts'
import { formatHex, formatInt, formatPercent, formatSize, parseSizeInput, spaceOf } from '../../lib/format.ts'
import { useSort } from '../../lib/useSort.ts'
import styles from './SectionsView.module.css'

type Col = 'name' | 'kind' | 'region' | 'address' | 'size' | 'load' | 'items'

const REGION_KINDS: RegionKind[] = ['flash', 'rom', 'ram', 'eeprom', 'external', 'other']

function CapacityInput({ value, onCommit }: { value: number; onCommit: (n: number | null) => void }) {
  const [text, setText] = useState<string | null>(null)
  const shown = text ?? (value > 0 ? `0x${value.toString(16).toUpperCase()}` : '')
  const commit = () => {
    if (text === null) return
    const n = text.trim() === '' ? null : parseSizeInput(text)
    if (n !== null || text.trim() === '') onCommit(n)
    setText(null)
  }
  return (
    <input
      className={`input mono ${styles.capInput}`}
      value={shown}
      placeholder="e.g. 64K"
      aria-label="Region capacity"
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
        if (e.key === 'Escape') setText(null)
      }}
    />
  )
}

export function SectionsView() {
  const doc = useDoc()
  const { map, analysis, overrides } = doc
  const setSectionOverride = useApp((s) => s.setSectionOverride)
  const setRegionOverride = useApp((s) => s.setRegionOverride)
  const resetOverrides = useApp((s) => s.resetOverrides)
  const [query, setQuery] = useState('')
  const deferred = useDeferredValue(query)
  const [kinds, setKinds] = useState<Set<SectionKind>>(new Set())
  const [showAll, setShowAll] = useState(false)
  const [detail, setDetail] = useState<DetailTarget | null>(null)
  const sort = useSort<Col>('address', 'asc')

  const regionCap = useMemo(() => {
    const m = new Map<string, number>()
    for (const r of analysis.regions) m.set(r.region.name, r.capacity)
    return m
  }, [analysis])

  const rows = useMemo(() => {
    const q = deferred.trim().toLowerCase()
    const out = map.sections
      .map((s, index) => ({ s, index, eff: effectiveSection(map, index, overrides) }))
      .filter(({ s, eff }) => {
        if (!showAll && (eff.alloc === 'noalloc' || s.size === 0)) return false
        if (kinds.size && !kinds.has(eff.kind)) return false
        if (q && !s.name.toLowerCase().includes(q) && !(s.region ?? '').toLowerCase().includes(q)) return false
        return true
      })
    const val = (r: (typeof out)[number]): number | string => {
      switch (sort.key) {
        case 'name':
          return r.s.name.toLowerCase()
        case 'kind':
          return r.eff.kind
        case 'region':
          return r.s.region ?? '￿'
        case 'address':
          return r.s.address + (r.s.space === map.spaces[0]?.id ? 0 : 1e15)
        case 'size':
          return r.s.size
        case 'load':
          return r.s.loadAddress ?? -1
        case 'items':
          return r.s.contributions.length
      }
    }
    return out.sort((a, b) => {
      const va = val(a)
      const vb = val(b)
      return (va < vb ? -1 : va > vb ? 1 : 0) * sort.sign || a.index - b.index
    })
  }, [map, overrides, deferred, kinds, showAll, sort.key, sort.sign])

  const presentKinds = useMemo(() => {
    const set = new Set<SectionKind>()
    map.sections.forEach((_, i) => set.add(effectiveSection(map, i, overrides).kind))
    return SECTION_KINDS.filter((k) => set.has(k))
  }, [map, overrides])

  const overrideCount = Object.keys(overrides.sections ?? {}).length + Object.keys(overrides.regions ?? {}).length
  const hidden = map.sections.length - rows.length
  const totalSize = rows.reduce((n, r) => n + (r.eff.alloc !== 'noalloc' ? r.s.size : 0), 0)

  return (
    <div className="container">
      <PageHeader
        eyebrow="Sections"
        title="Every output section."
        subtitle="What the linker placed, where, and how big it is. Reclassify a section if a name was guessed wrong; every view updates instantly."
        actions={
          overrideCount > 0 && (
            <button type="button" className="btn btn-secondary" onClick={resetOverrides}>
              <RotateCcw size={14} /> Reset {overrideCount} change{overrideCount === 1 ? '' : 's'}
            </button>
          )
        }
      />

      {analysis.regions.length > 0 && (
        <section className={`card ${styles.regions}`}>
          <h2 className="t-title3">Regions</h2>
          <p className="t-footnote c-secondary">
            Capacities come from the map. When a map does not state them, type the size of the memory (for example <span className="mono">64K</span> or{' '}
            <span className="mono">0x10000</span>) to get usage percentages.
          </p>
          <div className={styles.tableWrap}>
            <table className="table">
              <thead>
                <tr>
                  <th>Region</th>
                  <th>Type</th>
                  <th>Origin</th>
                  <th>Capacity</th>
                  <th className="r">Used</th>
                  <th className="r">Use</th>
                </tr>
              </thead>
              <tbody>
                {analysis.regions.map((u) => {
                  const space = spaceOf(map, u.region.space)
                  const ov = overrides.regions?.[u.region.name]
                  return (
                    <tr key={u.region.name + u.region.origin}>
                      <td>
                        <span className={styles.regionName}>{u.region.name}</span>
                        {u.region.synthetic && <span className="chip">Inferred</span>}
                      </td>
                      <td>
                        <select
                          className={`input ${styles.select}`}
                          value={u.kind}
                          aria-label={`Type of ${u.region.name}`}
                          onChange={(e) => setRegionOverride(u.region.name, { ...ov, kind: e.target.value as RegionKind })}
                        >
                          {REGION_KINDS.map((k) => (
                            <option key={k} value={k}>
                              {REGION_KIND_LABEL[k]}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="mono">{formatHex(u.region.origin, map.addressDigits)}</td>
                      <td>
                        <CapacityInput
                          value={u.capacity}
                          onCommit={(n) => setRegionOverride(u.region.name, n === null ? (ov?.kind ? { kind: ov.kind } : null) : { ...ov, length: n })}
                        />
                      </td>
                      <td className="r num">{formatSize(u.used, space)}</td>
                      <td className="r num">{formatPercent(u.percent)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <div className={styles.toolbar}>
        <SearchField value={query} onChange={setQuery} placeholder="Filter sections" />
        <div className={styles.kindChips} role="group" aria-label="Filter by kind">
          {presentKinds.map((k) => {
            const on = kinds.has(k)
            return (
              <button
                key={k}
                type="button"
                className={`${styles.kindChip} ${on ? styles.kindChipOn : ''}`}
                aria-pressed={on}
                onClick={() => {
                  const next = new Set(kinds)
                  if (on) next.delete(k)
                  else next.add(k)
                  setKinds(next)
                }}
              >
                <span className="dot" style={{ background: kindInk(k) }} />
                {KIND_INFO[k].label}
              </button>
            )
          })}
        </div>
        <label className={styles.toggle}>
          <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
          Include empty & debug
        </label>
      </div>

      {rows.length === 0 ? (
        <EmptyState title="No matching sections">Try a different filter{hidden ? `, or include empty and debug sections` : ''}.</EmptyState>
      ) : (
        <div className={`card ${styles.tableCard}`}>
          <div className={styles.tableWrap}>
            <table className="table">
              <thead>
                <tr>
                  <SortTh k="name" sort={sort} defaultDir="asc">
                    Section
                  </SortTh>
                  <SortTh k="kind" sort={sort} defaultDir="asc">
                    Kind
                  </SortTh>
                  <SortTh k="region" sort={sort} defaultDir="asc">
                    Region
                  </SortTh>
                  <SortTh k="address" sort={sort} defaultDir="asc">
                    Address
                  </SortTh>
                  <SortTh k="size" sort={sort} right>
                    Size
                  </SortTh>
                  <th className="r">Of region</th>
                  <SortTh k="load" sort={sort} defaultDir="asc">
                    Load address
                  </SortTh>
                  <SortTh k="items" sort={sort} right>
                    Inputs
                  </SortTh>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ s, index, eff }) => {
                  const cap = s.region ? regionCap.get(s.region) : undefined
                  return (
                    <tr key={index} className={styles.row} onClick={() => setDetail({ type: 'section', index })}>
                      <td className={styles.nameCell}>
                        <span className={styles.name} title={s.name}>
                          {s.name}
                        </span>
                      </td>
                      <td onClick={(e) => e.stopPropagation()}>
                        <span className={styles.kindCell}>
                          <span className="dot" style={{ background: kindInk(eff.kind) }} />
                          <select
                            className={`${styles.inlineSelect} ${eff.overridden ? styles.overridden : ''}`}
                            value={eff.kind}
                            aria-label={`Kind of ${s.name}`}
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
                        </span>
                      </td>
                      <td>{s.region ?? <span className="c-tertiary">—</span>}</td>
                      <td className="mono">{formatHex(s.address, map.addressDigits)}</td>
                      <td className="r num">{formatSize(s.size, spaceOf(map, s.space))}</td>
                      <td className="r num c-secondary">{cap && eff.alloc !== 'noalloc' ? formatPercent((s.size / cap) * 100) : '—'}</td>
                      <td className="mono c-secondary">
                        {s.loadAddress !== undefined && s.loadAddress !== s.address ? formatHex(s.loadAddress, map.addressDigits) : ''}
                      </td>
                      <td className="r num c-secondary">{formatInt(s.contributions.length)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <div className={styles.footer}>
            {formatInt(rows.length)} sections · {formatSize(totalSize, spaceOf(map, undefined))}
            {hidden > 0 && ` · ${formatInt(hidden)} hidden`}
          </div>
        </div>
      )}

      <DetailSheet key={detailKey(detail)} target={detail} onClose={() => setDetail(null)} />
    </div>
  )
}
