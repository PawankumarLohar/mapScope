/**
 * The vertical memory diagram: one rounded column, low
 * addresses at the bottom, pastel bands per segment, labels inside or on
 * leader lines, dashed heap/stack boundaries with growth arrows, a "code"
 * brace and Higher/Lower-memory annotations.
 */
import { useId, useMemo, useState, type KeyboardEvent, type MouseEvent } from 'react'
import type { AddressSpace } from '../../core/index.ts'
import { CODE_KINDS, layoutBands, type Band, type LaidBand, type ScaleMode } from '../lib/bands.ts'
import { kindFill, kindInk, kindLabel } from '../lib/colors.ts'
import { formatHex, formatPercent, formatSize, formatSizeExact } from '../lib/format.ts'
import { useTooltip } from '../lib/useTooltip.tsx'
import { TipBody } from './Tooltip.tsx'
import styles from './MemoryColumn.module.css'

export interface MemoryColumnProps {
  /** Bottom (low address) → top (high address). */
  bands: Band[]
  mode: ScaleMode
  /** Column height in px (the body, without annotations). */
  height: number
  width?: number
  minBand?: number
  /** segments: the program's memory segments with their address ranges; region: one region at its real addresses. */
  variant: 'segments' | 'region'
  space?: AddressSpace
  addressDigits?: number
  /** Total used to express a band as a percentage (region capacity / program size). */
  total?: number
  selectedKey?: string | null
  onSelect?: (band: Band) => void
  /** Region variant: address of the top edge (origin + length). */
  endAddress?: number
  /** Show sizes next to labels (off for decorative diagrams). */
  showSizes?: boolean
  /** Width reserved right of the column for leader labels (default 280). */
  labelWidth?: number
  /** Fade the bands in on first render (default true). */
  animate?: boolean
  /** Names of the address spaces, to mark where the column crosses from one space to another (Harvard targets). */
  spaceNames?: Record<string, string>
  'aria-label': string
}

const PAD_TOP = 18
const PAD_BOTTOM = 18
const LABEL_GUTTER = 280
const LABEL_LINE = 17

/** `k`: average glyph width as a fraction of the font size (the hand lettering is narrower). */
function approxWidth(text: string, size: number, k: number): number {
  return text.length * size * k
}

function fit(text: string, size: number, max: number, k: number): string {
  if (approxWidth(text, size, k) <= max) return text
  const n = Math.max(1, Math.floor(max / (size * k)) - 1)
  return text.slice(0, n) + '…'
}

interface OutsideLabel {
  band: LaidBand
  y: number
}

/** Greedy non-overlapping placement of outside labels, biggest bands first. */
function placeOutside(candidates: LaidBand[], padTop: number): OutsideLabel[] {
  const accepted: OutsideLabel[] = []
  const order = [...candidates].sort((a, b) => b.size - a.size)
  for (const band of order) {
    const y = padTop + band.y + band.h / 2
    if (accepted.every((l) => Math.abs(l.y - y) >= LABEL_LINE)) accepted.push({ band, y })
  }
  return accepted.sort((a, b) => a.y - b.y)
}

/** Curly brace path from y0 to y1 at x (opening to the left). */
function bracePath(x: number, y0: number, y1: number, w = 9): string {
  const mid = (y0 + y1) / 2
  const r = Math.min(w, (y1 - y0) / 4)
  return [
    `M ${x} ${y0}`,
    `Q ${x + r} ${y0} ${x + r} ${y0 + r}`,
    `L ${x + r} ${mid - r}`,
    `Q ${x + r} ${mid} ${x + 2 * r} ${mid}`,
    `Q ${x + r} ${mid} ${x + r} ${mid + r}`,
    `L ${x + r} ${y1 - r}`,
    `Q ${x + r} ${y1} ${x} ${y1}`,
  ].join(' ')
}

export function MemoryColumn({
  bands,
  mode,
  height,
  width = 230,
  minBand,
  variant,
  space,
  addressDigits = 8,
  total,
  selectedKey,
  onSelect,
  endAddress,
  showSizes = true,
  labelWidth = LABEL_GUTTER,
  animate = true,
  spaceNames,
  'aria-label': ariaLabel,
}: MemoryColumnProps) {
  const uid = useId().replace(/:/g, '')
  const tip = useTooltip()
  const [hover, setHover] = useState<string | null>(null)
  const segView = variant === 'segments'
  /* segment bands computed from a map carry address ranges: label them beside the column */
  const hasSpans = segView && bands.some((b) => b.span)
  const padTop = hasSpans ? 40 : PAD_TOP
  const padBottom = hasSpans ? 40 : PAD_BOTTOM
  const k = segView ? 0.42 : 0.56
  const aw = (t: string, size: number) => approxWidth(t, size, k)
  const ft = (t: string, size: number, max: number) => fit(t, size, max, k)
  const min = minBand ?? (segView ? 44 : 4)
  const laid = useMemo(() => layoutBands(bands, mode, height, min), [bands, mode, height, min])
  const sum = total ?? bands.reduce((s, b) => s + b.size, 0)

  const leftGutter = segView && !hasSpans ? 124 : Math.round(addressDigits * 7.4 + 34)
  const colX = leftGutter
  const colW = width
  const RIGHT_GUTTER = labelWidth
  const svgW = leftGutter + colW + RIGHT_GUTTER
  const svgH = height + padTop + padBottom

  /* ---------- labels: inside when they fit, else on a leader line ---------- */
  const inside = new Map<string, { title: string; sub: string | null; inline: string | null }>()
  const outsideCandidates: LaidBand[] = []
  for (const b of laid) {
    const sizeText = formatSize(segView ? b.bytes : b.size, segView ? undefined : space)
    if (segView && b.kind === 'free') {
      outsideCandidates.push(b)
      continue
    }
    const title = b.label
    if (!showSizes && b.h >= 22) inside.set(b.key, { title: ft(title, 14, colW - 24), sub: null, inline: null })
    else if (b.h >= 46) inside.set(b.key, { title: ft(title, 14, colW - 24), sub: ft(sizeText, 12, colW - 24), inline: null })
    else if (b.h >= 22) {
      const fits = aw(`${title} · ${sizeText}`, segView ? 14.5 : 13) <= colW - 24
      inside.set(b.key, { title: fits ? title : ft(title, 13, colW - 24), sub: null, inline: fits ? sizeText : null })
    } else if (b.kind !== 'free' || b.h >= 8) outsideCandidates.push(b)
  }
  const outside = placeOutside(outsideCandidates, padTop)

  /* ---------- "code" brace around the tallest run of adjacent code / constant segments ---------- */
  let brace: { y0: number; y1: number } | null = null
  if (segView) {
    let best: { y0: number; y1: number } | null = null
    let cur: { y0: number; y1: number } | null = null
    for (const b of laid) {
      if (CODE_KINDS.has(b.kind)) {
        cur = cur ? { y0: cur.y0, y1: b.y + b.h } : { y0: b.y, y1: b.y + b.h }
        if (!best || cur.y1 - cur.y0 > best.y1 - best.y0) best = cur
      } else cur = null
    }
    if (best) brace = { y0: padTop + best.y0 + 3, y1: padTop + best.y1 - 3 }
  }

  /* ---------- where the column crosses into another address space (program ↔ data memory) ---------- */
  const spaceBreaks: Array<{ y: number; upper: string; lower: string }> = []
  if (hasSpans && spaceNames) {
    for (let i = 1; i < laid.length; i++) {
      const up = laid[i - 1].span
      const lo = laid[i].span
      if (up && lo && up.space !== lo.space) spaceBreaks.push({ y: padTop + laid[i].y, upper: spaceNames[up.space] ?? up.space, lower: spaceNames[lo.space] ?? lo.space })
    }
  }

  /* ---------- segment address ranges: end at the top edge, start at the bottom edge ---------- */
  const spanLabels: Array<{ y: number; edge: number; addr: number }> = []
  if (hasSpans) {
    for (const b of laid) {
      if (!b.span) continue
      const top = padTop + b.y
      const bottom = top + b.h
      if (b.h >= 34) {
        spanLabels.push({ y: top + 10, edge: top, addr: b.span.end })
        spanLabels.push({ y: bottom - 10, edge: bottom, addr: b.span.start })
      } else if (b.h >= 16) spanLabels.push({ y: top + b.h / 2, edge: bottom, addr: b.span.start })
    }
  }

  /* ---------- address ticks (region variant) ---------- */
  const ticks: Array<{ y: number; addr: number }> = []
  if (!segView) {
    const all: Array<{ y: number; addr: number; force: boolean }> = []
    laid.forEach((b, i) => {
      if (b.start === undefined) return
      all.push({ y: padTop + b.y + b.h, addr: b.start, force: i === laid.length - 1 })
    })
    if (endAddress !== undefined) all.push({ y: padTop, addr: endAddress, force: true })
    else if (laid.length && laid[0].start !== undefined) all.push({ y: padTop, addr: laid[0].start + laid[0].size, force: true })
    for (const t of [...all].sort((a, b) => Number(b.force) - Number(a.force))) {
      if (ticks.every((k) => Math.abs(k.y - t.y) >= 14)) ticks.push(t)
    }
  }

  const activate = (b: Band) => onSelect?.(b)
  const onKey = (e: KeyboardEvent, b: Band) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      activate(b)
    }
  }
  const showTip = (e: MouseEvent, b: LaidBand) => {
    const rows: Array<[string, string]> = []
    rows.push(['Kind', b.role === 'load' ? `${kindLabel(b.kind)} (init image)` : kindLabel(b.kind, segView)])
    if (b.start !== undefined) rows.push(['Range', `${formatHex(b.start, addressDigits)} – ${formatHex(b.start + b.size - 1, addressDigits)}`])
    if (b.span) {
      rows.push(['Addresses', `${formatHex(b.span.start, addressDigits)} – ${formatHex(b.span.end, addressDigits)}`])
      if (b.span.region) rows.push(['Region', b.span.region])
    }
    rows.push(['Size', formatSizeExact(segView ? b.bytes : b.size, segView ? undefined : space)])
    if (sum > 0) rows.push([segView ? 'Share' : 'Of region', formatPercent((b.size / sum) * 100)])
    if (b.sections) rows.push(['Sections', String(b.sections)])
    tip.show(<TipBody title={b.label} swatch={kindInk(b.kind)} rows={rows} />, e)
  }

  return (
    <div className={styles.wrap}>
      <svg
        className={`${styles.svg} ${segView ? styles.hand : ''} ${animate ? '' : styles.still}`}
        width={svgW}
        height={svgH}
        viewBox={`0 0 ${svgW} ${svgH}`}
        role="group"
        aria-label={ariaLabel}
      >
        <defs>
          <clipPath id={`clip-${uid}`}>
            <rect x={colX} y={padTop} width={colW} height={height} rx={16} />
          </clipPath>
          <pattern id={`hatch-${uid}`} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="7" height="7" style={{ fill: 'transparent' }} />
            <line x1="0" y1="0" x2="0" y2="7" className={styles.hatchLine} />
          </pattern>
          <marker id={`arrow-${uid}`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" className={styles.arrowHead} />
          </marker>
        </defs>

        {/* bands */}
        <g clipPath={`url(#clip-${uid})`}>
          {laid.map((b, i) => {
            const y = padTop + b.y
            const selected = selectedKey === b.key
            const label = inside.get(b.key)
            return (
              <g
                key={b.key}
                className={`${styles.band} ${onSelect ? styles.interactive : ''}`}
                style={{ animationDelay: `${Math.min(i, 20) * 28}ms` }}
                role={onSelect ? 'button' : undefined}
                tabIndex={onSelect ? 0 : undefined}
                aria-label={`${b.label}, ${formatSize(segView ? b.bytes : b.size, segView ? undefined : space)}`}
                onClick={() => activate(b)}
                onKeyDown={(e) => onKey(e, b)}
                onMouseMove={(e) => {
                  setHover(b.key)
                  showTip(e, b)
                }}
                onMouseLeave={() => {
                  setHover(null)
                  tip.hide()
                }}
              >
                <rect x={colX} y={y} width={colW} height={Math.max(b.h, 0.5)} style={{ fill: kindFill(b.kind) }} />
                {b.role === 'load' && <rect x={colX} y={y} width={colW} height={b.h} style={{ fill: `url(#hatch-${uid})` }} />}
                {(hover === b.key || selected) && (
                  <rect
                    x={colX + 1.5}
                    y={y + 1.5}
                    width={colW - 3}
                    height={Math.max(b.h - 3, 1)}
                    rx={b.h > 12 ? 6 : 1}
                    className={selected ? styles.selected : styles.hovered}
                  />
                )}
                {label && (
                  <text x={colX + colW / 2} y={y + b.h / 2} textAnchor="middle" className={styles.inside}>
                    <tspan
                      x={colX + colW / 2}
                      dy={label.sub ? '-0.25em' : '0.35em'}
                      className={segView ? styles.insideTitleTextbook : styles.insideTitle}
                      style={{ fill: kindInk(b.kind) }}
                    >
                      {label.title}
                    </tspan>
                    {label.inline && <tspan className={styles.insideInline}> · {label.inline}</tspan>}
                    {label.sub && (
                      <tspan x={colX + colW / 2} dy="1.45em" className={styles.insideSub}>
                        {label.sub}
                      </tspan>
                    )}
                  </text>
                )}
              </g>
            )
          })}
          {/* separators */}
          {laid.slice(1).map((b) => (
            <line key={`sep-${b.key}`} x1={colX} x2={colX + colW} y1={padTop + b.y} y2={padTop + b.y} className={styles.separator} />
          ))}
          {/* heap / stack growth boundaries */}
          {laid.map((b, i) => {
            const isStack = b.kind === 'stack'
            const isHeap = b.kind === 'heap'
            if (!isStack && !isHeap) return null
            const edge = padTop + (isStack ? b.y + b.h : b.y)
            const neighbour = isStack ? laid[i + 1] : laid[i - 1]
            const cx = colX + colW / 2
            const room = neighbour && neighbour.kind === 'free' ? neighbour.h : 0
            const len = Math.min(26, room - 10)
            return (
              <g key={`edge-${b.key}`} pointerEvents="none">
                <line x1={colX} x2={colX + colW} y1={edge} y2={edge} className={styles.dashed} />
                {len >= 12 && (
                  <line
                    x1={cx}
                    x2={cx}
                    y1={isStack ? edge + 5 : edge - 5}
                    y2={isStack ? edge + 5 + len : edge - 5 - len}
                    className={styles.growth}
                    markerEnd={`url(#arrow-${uid})`}
                  />
                )}
              </g>
            )
          })}
        </g>

        {/* outline */}
        <rect x={colX} y={padTop} width={colW} height={height} rx={16} className={styles.outline} />

        {/* outside labels */}
        {outside.map(({ band: b, y }) => {
          const x0 = colX + colW
          const by = padTop + b.y + b.h / 2
          const text = segView ? b.label : `${b.label}`
          const size = formatSize(segView ? b.bytes : b.size, segView ? undefined : space)
          return (
            <g key={`out-${b.key}`} className={styles.outside}>
              {segView ? (
                <line x1={x0 + 8} x2={x0 + 34} y1={y} y2={y} className={styles.leaderArrow} markerEnd={`url(#arrow-${uid})`} />
              ) : (
                <>
                  <circle cx={x0} cy={by} r={2} className={styles.leaderDot} />
                  <path d={`M ${x0} ${by} L ${x0 + 14} ${by} L ${x0 + 26} ${y} L ${x0 + 32} ${y}`} className={styles.leader} />
                </>
              )}
              <text x={x0 + (segView ? 42 : 37)} y={y} dy="0.35em" className={segView ? styles.outsideTextbook : styles.outsideText}>
                <tspan>{ft(text, 13, RIGHT_GUTTER - 50 - (showSizes ? aw(size, 12) + 10 : 0))}</tspan>
                {showSizes && (
                  <tspan className={styles.outsideSize} dx="6">
                    {size}
                  </tspan>
                )}
              </text>
            </g>
          )
        })}

        {/* "code" brace */}
        {brace && brace.y1 - brace.y0 > 16 && (
          <g className={styles.brace} pointerEvents="none">
            <path d={bracePath(colX + colW + 12, brace.y0, brace.y1)} />
            <text x={colX + colW + 36} y={(brace.y0 + brace.y1) / 2} dy="0.35em">
              code
            </text>
          </g>
        )}

        {/* Higher / Lower memory annotations */}
        {segView && hasSpans && (
          <g className={styles.memArrows} pointerEvents="none">
            <line x1={colX + colW / 2} x2={colX + colW / 2} y1={padTop - 8} y2={padTop - 32} markerEnd={`url(#arrow-${uid})`} />
            <text x={colX + colW / 2 + 10} y={padTop - 20} dy="0.35em">
              Higher memory
            </text>
            <line x1={colX + colW / 2} x2={colX + colW / 2} y1={padTop + height + 8} y2={padTop + height + 32} markerEnd={`url(#arrow-${uid})`} />
            <text x={colX + colW / 2 + 10} y={padTop + height + 20} dy="0.35em">
              Lower memory
            </text>
          </g>
        )}
        {segView && !hasSpans && (
          <g className={styles.memArrows} pointerEvents="none">
            <text x={colX - 34} y={padTop + 14} dy="0.35em" textAnchor="end">
              Higher Memory
            </text>
            <line x1={colX - 28} x2={colX - 8} y1={padTop + 14} y2={padTop + 14} markerEnd={`url(#arrow-${uid})`} />
            <text x={colX - 34} y={padTop + height - 14} dy="0.35em" textAnchor="end">
              Lower Memory
            </text>
            <line x1={colX - 28} x2={colX - 8} y1={padTop + height - 14} y2={padTop + height - 14} markerEnd={`url(#arrow-${uid})`} />
          </g>
        )}

        {/* address-space breaks: a torn edge across the column, with the two spaces named beside it */}
        {spaceBreaks.map((b, i) => {
          const teeth = 12
          const step = colW / teeth
          const d = Array.from({ length: teeth + 1 }, (_, k) => `${k === 0 ? 'M' : 'L'}${(colX + k * step).toFixed(1)} ${(b.y + (k % 2 ? -3 : 3)).toFixed(1)}`).join(' ')
          return (
            <g key={`break-${i}`} className={styles.spaceBreak} pointerEvents="none">
              <path d={d} className={styles.breakGap} />
              <path d={d} className={styles.breakLine} />
              <text x={colX + colW + 12} y={b.y - 11} dy="0.35em">
                {b.upper} ↑
              </text>
              <text x={colX + colW + 12} y={b.y + 12} dy="0.35em">
                {b.lower} ↓
              </text>
            </g>
          )
        })}

        {/* segment address ranges */}
        {spanLabels.map((t, i) => (
          <g key={`span-${i}`} className={styles.tick}>
            <line x1={colX - 6} x2={colX} y1={t.edge} y2={t.edge} />
            <text x={colX - 10} y={t.y} dy="0.35em" textAnchor="end">
              {formatHex(t.addr, addressDigits)}
            </text>
          </g>
        ))}

        {/* address ticks */}
        {ticks.map((t) => (
          <g key={`tick-${t.y}`} className={styles.tick}>
            <line x1={colX - 6} x2={colX} y1={t.y} y2={t.y} />
            <text x={colX - 10} y={t.y} dy="0.35em" textAnchor="end">
              {formatHex(t.addr, addressDigits)}
            </text>
          </g>
        ))}
      </svg>
      {tip.node}
    </div>
  )
}
