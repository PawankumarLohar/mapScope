import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { hierarchy, treemap, treemapSquarify } from 'd3-hierarchy'
import { KIND_INFO, type SectionKind } from '../../../core/index.ts'
import { useDoc } from '../../store.ts'
import { PageHeader } from '../../components/PageHeader.tsx'
import { SearchField } from '../../components/SearchField.tsx'
import { SegmentedControl } from '../../components/SegmentedControl.tsx'
import { SortTh } from '../../components/SortTh.tsx'
import { EmptyState } from '../../components/EmptyState.tsx'
import { TipBody } from '../../components/Tooltip.tsx'
import { useTooltip } from '../../lib/useTooltip.tsx'
import { keyHue } from '../../lib/colors.ts'
import { fileName, formatBytes, formatInt, formatPercent } from '../../lib/format.ts'
import { useSort } from '../../lib/useSort.ts'
import styles from './ModulesView.module.css'

type Group = 'objects' | 'libraries'
type Metric = 'total' | 'rom' | 'ram'
type Col = 'name' | 'library' | 'code' | 'rodata' | 'data' | 'bss' | 'rom' | 'ram' | 'total'

const GROUPS = [
  { value: 'objects', label: 'Object files' },
  { value: 'libraries', label: 'Libraries' },
] as const

const METRICS = [
  { value: 'total', label: 'Total' },
  { value: 'rom', label: 'Flash / ROM' },
  { value: 'ram', label: 'RAM' },
] as const

interface Item {
  key: string
  name: string
  library: string
  byKind: Partial<Record<SectionKind, number>>
  rom: number
  ram: number
  total: number
  count: number
}

interface TreeDatum {
  name: string
  key?: string
  library?: string
  value?: number
  children?: TreeDatum[]
}

function libLabel(lib: string | undefined): string {
  if (!lib) return 'Application'
  if (lib === '(application)') return 'Application'
  if (lib === '(linker)') return 'Linker'
  return fileName(lib)
}

function Treemap({ items, metric, onPick }: { items: Item[]; metric: Metric; onPick: (it: Item) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const tip = useTooltip()
  const height = 440

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(() => setWidth(el.clientWidth))
    ro.observe(el)
    setWidth(el.clientWidth)
    return () => ro.disconnect()
  }, [])

  const layout = useMemo(() => {
    if (width <= 0) return null
    const byLib = new Map<string, TreeDatum[]>()
    for (const it of items) {
      const v = it[metric]
      if (v <= 0) continue
      const lib = libLabel(it.library)
      byLib.set(lib, [...(byLib.get(lib) ?? []), { name: it.name, key: it.key, library: lib, value: v }])
    }
    if (!byLib.size) return null
    const data: TreeDatum = { name: 'root', children: [...byLib.entries()].map(([name, children]) => ({ name, children })) }
    const root = hierarchy(data)
      .sum((d) => d.value ?? 0)
      .sort((a, b) => (b.value ?? 0) - (a.value ?? 0))
    return treemap<TreeDatum>().tile(treemapSquarify.ratio(1.3)).size([width, height]).paddingOuter(3).paddingTop(22).paddingInner(2).round(true)(root)
  }, [items, metric, width])

  const total = layout?.value ?? 0
  const byKey = useMemo(() => new Map(items.map((i) => [i.key, i])), [items])

  return (
    <div ref={ref} className={styles.treemap} style={{ height }}>
      {layout?.children?.map((g) => (
        <div
          key={g.data.name}
          className={styles.group}
          style={{ left: g.x0, top: g.y0, width: g.x1 - g.x0, height: g.y1 - g.y0, ['--h' as string]: keyHue(g.data.name) }}
        >
          {g.x1 - g.x0 > 60 && (
            <div className={styles.groupLabel}>
              {g.data.name} <span>{formatBytes(g.value ?? 0)}</span>
            </div>
          )}
        </div>
      ))}
      {layout?.leaves().map((leaf) => {
        const w = leaf.x1 - leaf.x0
        const h = leaf.y1 - leaf.y0
        const it = leaf.data.key ? byKey.get(leaf.data.key) : undefined
        return (
          <button
            type="button"
            key={leaf.data.key ?? leaf.data.name}
            className={styles.leaf}
            style={{ left: leaf.x0, top: leaf.y0, width: w, height: h, ['--h' as string]: keyHue(leaf.data.library ?? '') }}
            onClick={() => it && onPick(it)}
            onMouseMove={(e) =>
              tip.show(
                <TipBody
                  title={leaf.data.name}
                  rows={[
                    ['Library', leaf.data.library ?? ''],
                    ['Size', formatBytes(leaf.value ?? 0)],
                    ['Share', formatPercent(((leaf.value ?? 0) / Math.max(1, total)) * 100)],
                  ]}
                />,
                e,
              )
            }
            onMouseLeave={tip.hide}
            aria-label={`${leaf.data.name}: ${formatBytes(leaf.value ?? 0)}`}
          >
            {w > 54 && h > 26 && (
              <span className={styles.leafText}>
                <span className={styles.leafName}>{leaf.data.name}</span>
                {h > 42 && <span className={styles.leafSize}>{formatBytes(leaf.value ?? 0)}</span>}
              </span>
            )}
          </button>
        )
      })}
      {tip.node}
    </div>
  )
}

export function ModulesView() {
  const doc = useDoc()
  const { analysis } = doc
  const [group, setGroup] = useState<Group>('objects')
  const [metric, setMetric] = useState<Metric>('total')
  const [query, setQuery] = useState('')
  const deferred = useDeferredValue(query)
  const sort = useSort<Col>('total')

  const items: Item[] = useMemo(
    () =>
      group === 'objects'
        ? analysis.modules.map((m) => ({
            key: m.object + '|' + (m.library ?? ''),
            name: m.name,
            library: m.library ?? (m.object.startsWith('(') ? '(linker)' : '(application)'),
            byKind: m.byKind,
            rom: m.rom,
            ram: m.ram,
            total: m.total,
            count: m.symbols,
          }))
        : analysis.libraries.map((l) => ({
            key: l.library,
            name: libLabel(l.library),
            library: l.library,
            byKind: l.byKind,
            rom: l.rom,
            ram: l.ram,
            total: l.total,
            count: l.objects,
          })),
    [analysis, group],
  )

  const rows = useMemo(() => {
    const q = deferred.trim().toLowerCase()
    const filtered = q ? items.filter((i) => i.name.toLowerCase().includes(q) || libLabel(i.library).toLowerCase().includes(q)) : items
    const v = (i: Item): number | string => {
      switch (sort.key) {
        case 'name':
          return i.name.toLowerCase()
        case 'library':
          return libLabel(i.library).toLowerCase()
        case 'code':
          return (i.byKind.code ?? 0) + (i.byKind.vectors ?? 0)
        case 'rodata':
          return i.byKind.rodata ?? 0
        case 'data':
          return i.byKind.data ?? 0
        case 'bss':
          return (i.byKind.bss ?? 0) + (i.byKind.noinit ?? 0)
        default:
          return i[sort.key]
      }
    }
    return [...filtered].sort((a, b) => {
      const x = v(a)
      const y = v(b)
      return (x < y ? -1 : x > y ? 1 : 0) * sort.sign
    })
  }, [items, deferred, sort.key, sort.sign])

  const total = items.reduce((n, i) => n + i[metric], 0)

  return (
    <div className="container">
      <PageHeader
        eyebrow="Modules"
        title="What each file costs."
        subtitle="Flash and RAM attributed to every object file and library the linker pulled in. Libraries are grouped; click a tile to find it in the table."
        actions={
          <>
            <SegmentedControl aria-label="Group by" options={GROUPS} value={group} onChange={setGroup} />
            <SegmentedControl aria-label="Measure" options={METRICS} value={metric} onChange={setMetric} />
          </>
        }
      />

      {items.length === 0 ? (
        <EmptyState title="No module information">This map does not attribute input sections to object files.</EmptyState>
      ) : (
        <>
          <div className={`card ${styles.treemapCard}`}>
            <Treemap items={items} metric={metric} onPick={(it) => setQuery(it.name)} />
            <div className={styles.caption}>
              {formatInt(items.length)} {group === 'objects' ? 'object files' : 'libraries'} · {formatBytes(total)}{' '}
              {metric === 'total' ? 'in total' : metric === 'rom' ? 'of flash / ROM' : 'of RAM'}
            </div>
          </div>

          <div className={styles.toolbar}>
            <SearchField value={query} onChange={setQuery} placeholder={group === 'objects' ? 'Filter object files' : 'Filter libraries'} />
          </div>

          <div className={`card ${styles.tableCard}`}>
            <div className={styles.tableWrap}>
              <table className="table">
                <thead>
                  <tr>
                    <SortTh k="name" sort={sort} defaultDir="asc">
                      {group === 'objects' ? 'Object file' : 'Library'}
                    </SortTh>
                    {group === 'objects' && (
                      <SortTh k="library" sort={sort} defaultDir="asc">
                        Library
                      </SortTh>
                    )}
                    <SortTh k="code" sort={sort} right>
                      {KIND_INFO.code.label}
                    </SortTh>
                    <SortTh k="rodata" sort={sort} right>
                      Constants
                    </SortTh>
                    <SortTh k="data" sort={sort} right>
                      Data
                    </SortTh>
                    <SortTh k="bss" sort={sort} right>
                      BSS
                    </SortTh>
                    <SortTh k="rom" sort={sort} right>
                      Flash / ROM
                    </SortTh>
                    <SortTh k="ram" sort={sort} right>
                      RAM
                    </SortTh>
                    <SortTh k="total" sort={sort} right>
                      Total
                    </SortTh>
                    <th className="r">Share</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, 1000).map((i) => (
                    <tr key={i.key}>
                      <td className={styles.nameCell} title={i.key}>
                        <span className={styles.swatch} style={{ ['--h' as string]: keyHue(libLabel(i.library)) }} />
                        <span className={styles.name}>{i.name}</span>
                      </td>
                      {group === 'objects' && <td className="c-secondary">{libLabel(i.library)}</td>}
                      <td className="r num">{formatBytes((i.byKind.code ?? 0) + (i.byKind.vectors ?? 0))}</td>
                      <td className="r num">{formatBytes(i.byKind.rodata ?? 0)}</td>
                      <td className="r num">{formatBytes(i.byKind.data ?? 0)}</td>
                      <td className="r num">{formatBytes((i.byKind.bss ?? 0) + (i.byKind.noinit ?? 0))}</td>
                      <td className="r num">{formatBytes(i.rom)}</td>
                      <td className="r num">{formatBytes(i.ram)}</td>
                      <td className="r num">
                        <strong>{formatBytes(i.total)}</strong>
                      </td>
                      <td className="r num c-secondary">{formatPercent((i[metric] / Math.max(1, total)) * 100)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {rows.length > 1000 && <div className={styles.footer}>Showing the first 1,000 of {formatInt(rows.length)} — refine the filter to see more.</div>}
          </div>
        </>
      )}
    </div>
  )
}
