import { useDeferredValue, useMemo, useRef, useState } from 'react'
import { useWindowVirtualizer } from '@tanstack/react-virtual'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { KIND_INFO, SECTION_KINDS, effectiveSection, type MapSymbol, type SectionKind } from '../../../core/index.ts'
import { useDoc } from '../../store.ts'
import { PageHeader } from '../../components/PageHeader.tsx'
import { SearchField } from '../../components/SearchField.tsx'
import { SegmentedControl } from '../../components/SegmentedControl.tsx'
import { DetailSheet } from '../../components/DetailSheet.tsx'
import { EmptyState } from '../../components/EmptyState.tsx'
import { detailKey, type DetailTarget } from '../../lib/detail.ts'
import { kindInk } from '../../lib/colors.ts'
import { fileName, formatHex, formatInt, formatSize, formatSizeExact, spaceOf } from '../../lib/format.ts'
import { useSort } from '../../lib/useSort.ts'
import styles from './SymbolsView.module.css'

type Col = 'name' | 'address' | 'size' | 'section' | 'object'
type TypeFilter = 'all' | 'func' | 'object'

const TYPES = [
  { value: 'all', label: 'All' },
  { value: 'func', label: 'Functions' },
  { value: 'object', label: 'Variables' },
] as const

const TYPE_LABEL: Record<string, string> = { func: 'Function', object: 'Variable', section: 'Section', abs: 'Absolute', unknown: '—' }

interface Row {
  sym: MapSymbol
  lower: string
  kind: SectionKind | undefined
  sectionName: string
}

function matcher(q: string): ((s: string) => boolean) | null {
  const t = q.trim()
  if (!t) return null
  if (t.length > 2 && t.startsWith('/') && t.endsWith('/')) {
    try {
      const re = new RegExp(t.slice(1, -1), 'i')
      return (s) => re.test(s)
    } catch {
      return () => false
    }
  }
  const lower = t.toLowerCase()
  return (s) => s.includes(lower)
}

export function SymbolsView() {
  const doc = useDoc()
  const { map, overrides } = doc
  const [query, setQuery] = useState('')
  const deferred = useDeferredValue(query)
  const [type, setType] = useState<TypeFilter>('all')
  const [kind, setKind] = useState<SectionKind | 'all'>('all')
  const [linker, setLinker] = useState(false)
  const [detail, setDetail] = useState<DetailTarget | null>(null)
  const sort = useSort<Col>('size')
  const listRef = useRef<HTMLDivElement>(null)

  const all: Row[] = useMemo(
    () =>
      map.symbols.map((sym) => {
        const sec = sym.section !== undefined ? map.sections[sym.section] : undefined
        const kind = sym.section !== undefined ? effectiveSection(map, sym.section, overrides).kind : undefined
        return { sym, lower: sym.name.toLowerCase(), kind, sectionName: sec?.name ?? '' }
      }),
    [map, overrides],
  )

  const presentKinds = useMemo(() => {
    const set = new Set<SectionKind>()
    for (const r of all) if (r.kind) set.add(r.kind)
    return SECTION_KINDS.filter((k) => set.has(k))
  }, [all])

  const rows = useMemo(() => {
    const match = matcher(deferred)
    const filtered = all.filter((r) => {
      if (!linker && r.sym.linkerGenerated) return false
      if (type !== 'all' && r.sym.type !== type) return false
      if (kind !== 'all' && r.kind !== kind) return false
      if (match && !match(r.lower) && !(r.sym.object && match(r.sym.object.toLowerCase()))) return false
      return true
    })
    const key = sort.key
    const sign = sort.sign
    const cmp = (a: Row, b: Row): number => {
      switch (key) {
        case 'name':
          return a.lower < b.lower ? -1 : a.lower > b.lower ? 1 : 0
        case 'address':
          return a.sym.address - b.sym.address
        case 'size':
          return (a.sym.size ?? -1) - (b.sym.size ?? -1)
        case 'section':
          return a.sectionName.localeCompare(b.sectionName)
        case 'object':
          return fileName(a.sym.object).localeCompare(fileName(b.sym.object))
      }
    }
    return filtered.sort((a, b) => cmp(a, b) * sign || a.sym.address - b.sym.address)
  }, [all, deferred, type, kind, linker, sort.key, sort.sign])

  // The virtualizer is intentionally re-read on every render (no React Compiler in this project).
  // oxlint-disable-next-line react/incompatible-library
  const virtualizer = useWindowVirtualizer({
    count: rows.length,
    estimateSize: () => 44,
    overscan: 12,
    scrollMargin: listRef.current?.offsetTop ?? 0,
  })

  const totalSize = useMemo(() => rows.reduce((n, r) => n + (r.sym.size ?? 0), 0), [rows])
  const digits = map.addressDigits

  const head = (k: Col, label: string, right = false, defaultDir: 'asc' | 'desc' = 'desc') => (
    <button
      type="button"
      className={`${styles.th} ${right ? styles.right : ''} ${sort.key === k ? styles.thActive : ''}`}
      onClick={() => sort.toggle(k, defaultDir)}
      aria-sort={sort.key === k ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
    >
      {label}
      {sort.key === k && (sort.dir === 'asc' ? <ChevronUp size={12} /> : <ChevronDown size={12} />)}
    </button>
  )

  return (
    <div className="container">
      <PageHeader
        eyebrow="Symbols"
        title="Find the heavy hitters."
        subtitle={`${formatInt(map.symbols.length)} symbols from the map. Search by name or object file; wrap a pattern in slashes for a regular expression.`}
      />

      <div className={styles.toolbar}>
        <SearchField value={query} onChange={setQuery} placeholder="Search symbols" className={styles.search} />
        <SegmentedControl aria-label="Symbol type" options={TYPES} value={type} onChange={setType} />
        <select className={`input ${styles.select}`} value={kind} onChange={(e) => setKind(e.target.value as SectionKind | 'all')} aria-label="Memory kind">
          <option value="all">All memory kinds</option>
          {presentKinds.map((k) => (
            <option key={k} value={k}>
              {KIND_INFO[k].label}
            </option>
          ))}
        </select>
        <label className={styles.toggle}>
          <input type="checkbox" checked={linker} onChange={(e) => setLinker(e.target.checked)} />
          Linker symbols
        </label>
      </div>

      {rows.length === 0 ? (
        <EmptyState title={map.symbols.length ? 'No matching symbols' : 'No symbols in this map'}>
          {map.symbols.length ? 'Try another search or filter.' : 'The linker was not asked to list symbols.'}
        </EmptyState>
      ) : (
        <div className={`card ${styles.table}`}>
          <div className={styles.headRow}>
            {head('name', 'Name', false, 'asc')}
            {head('address', 'Address', false, 'asc')}
            {head('size', 'Size', true)}
            <span className={styles.th}>Type</span>
            {head('section', 'Section', false, 'asc')}
            {head('object', 'Defined in', false, 'asc')}
          </div>
          <div ref={listRef} style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
            {virtualizer.getVirtualItems().map((v) => {
              const r = rows[v.index]
              const s = r.sym
              const space = spaceOf(map, s.space ?? (s.section !== undefined ? map.sections[s.section].space : undefined))
              return (
                <div
                  key={v.key}
                  className={styles.row}
                  style={{ transform: `translateY(${v.start - virtualizer.options.scrollMargin}px)` }}
                  onClick={() => s.section !== undefined && setDetail({ type: 'section', index: s.section })}
                  role="row"
                >
                  <span className={styles.name} title={s.aliases?.length ? `${s.name} (aliases: ${s.aliases.join(', ')})` : s.name}>
                    {r.kind && <span className="dot" style={{ background: kindInk(r.kind) }} />}
                    <span className={styles.nameText}>{s.name}</span>
                    {s.binding === 'weak' && <span className={styles.badge}>weak</span>}
                    {s.binding === 'local' && <span className={styles.badge}>local</span>}
                  </span>
                  <span className="mono c-secondary">{formatHex(s.address, digits)}</span>
                  <span className={`${styles.right} num`} title={s.size !== undefined ? formatSizeExact(s.size, space) : undefined}>
                    {s.size !== undefined ? formatSize(s.size, space) : '—'}
                    {s.sizeSource === 'derived' && <span className={styles.derived} title="Derived from the next symbol's address">≈</span>}
                  </span>
                  <span className="c-secondary">{TYPE_LABEL[s.type ?? 'unknown']}</span>
                  <span className={`${styles.ellipsis} mono c-secondary`}>{r.sectionName}</span>
                  <span className={`${styles.ellipsis} c-secondary`} title={s.object}>
                    {s.library ? `${fileName(s.library)}(${fileName(s.object)})` : fileName(s.object)}
                  </span>
                </div>
              )
            })}
          </div>
          <div className={styles.footer}>
            {formatInt(rows.length)} symbols · {formatSize(totalSize, spaceOf(map, undefined))} with known sizes
          </div>
        </div>
      )}

      <DetailSheet key={detailKey(detail)} target={detail} onClose={() => setDetail(null)} />
    </div>
  )
}
