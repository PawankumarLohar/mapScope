/**
 * Display formatting. Sizes use 1024-based units (the datasheet convention:
 * "512 KB flash" = 524 288 bytes).
 */
import type { AddressSpace, LinkMap } from '../../core/index.ts'

const INT = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
const ONE_DEC = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 })
const TWO_DEC = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 })

/** 12345 → "12,345" */
export function formatInt(n: number): string {
  return INT.format(Math.round(n))
}

/** Bytes → "0 B", "512 B", "4 KB", "1.5 KB", "12.3 KB", "175 KB", "1.25 MB". */
export function formatBytes(n: number): string {
  const abs = Math.abs(n)
  if (abs < 1024) return `${formatInt(n)} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let v = n / 1024
  let u = 0
  while (Math.abs(v) >= 1024 && u < units.length - 1) {
    v /= 1024
    u++
  }
  const fmt = Math.abs(v) < 10 ? TWO_DEC : Math.abs(v) < 100 ? ONE_DEC : INT
  return `${fmt.format(v)} ${units[u]}`
}

/** Short size for tight spaces: "12K", "1.2M", "512". */
export function formatBytesCompact(n: number): string {
  const abs = Math.abs(n)
  if (abs < 1024) return `${Math.round(n)}`
  if (abs < 1024 * 1024) return `${(n / 1024).toFixed(abs < 10 * 1024 ? 1 : 0)}K`
  return `${(n / 1024 / 1024).toFixed(1)}M`
}

/** Size in the address units of `space`: bytes → formatBytes; other units → "1,234 words". */
export function formatSize(n: number, space?: AddressSpace): string {
  if (!space || space.unit === 'byte') return formatBytes(n)
  const unit = space.unit
  const plural = Math.round(Math.abs(n)) === 1 ? unit : unit.endsWith('s') ? unit : `${unit}s`
  if (Math.abs(n) >= 100_000) return `${ONE_DEC.format(n / 1024)} K ${plural}`
  return `${formatInt(n)} ${plural}`
}

/** Exact size with unit: "12,345 bytes" / "1,234 words". */
export function formatSizeExact(n: number, space?: AddressSpace): string {
  const unit = !space || space.unit === 'byte' ? 'byte' : space.unit
  const plural = Math.round(Math.abs(n)) === 1 ? unit : unit.endsWith('s') ? unit : `${unit}s`
  return `${formatInt(n)} ${plural}`
}

/** Signed size change: "+1.2 KB", "−340 B", "0 B". */
export function formatDelta(n: number, space?: AddressSpace): string {
  if (n === 0) return space && space.unit !== 'byte' ? `0 ${space.unit}s` : '0 B'
  const s = formatSize(Math.abs(n), space)
  return n > 0 ? `+${s}` : `−${s}`
}

/** Address → "0x08000000" padded to `digits` hex digits. */
export function formatHex(n: number | undefined, digits = 8): string {
  if (n === undefined || !Number.isFinite(n)) return '—'
  const h = Math.round(n).toString(16).toUpperCase().padStart(digits, '0')
  return `0x${h}`
}

/** Hex for a given map (uses the map's address width). */
export function hexFor(map: LinkMap, n: number | undefined): string {
  return formatHex(n, map.addressDigits)
}

/** 63.236 → "63.2%", 0.04 → "0.04%", null → "—". */
export function formatPercent(p: number | null | undefined): string {
  if (p === null || p === undefined || !Number.isFinite(p)) return '—'
  if (p === 0) return '0%'
  if (Math.abs(p) < 0.01) return p > 0 ? '<0.01%' : '>−0.01%'
  if (Math.abs(p) < 0.1) return `${p.toFixed(2)}%`
  if (Math.abs(p) < 10) return `${p.toFixed(1)}%`
  return `${p.toFixed(1)}%`
}

/** Look up the AddressSpace object for an id. */
export function spaceOf(map: LinkMap, id: string | undefined): AddressSpace | undefined {
  return map.spaces.find((s) => s.id === (id ?? map.spaces[0]?.id))
}

/** Usage colour bucket for meters. */
export function usageLevel(percent: number | null | undefined): 'ok' | 'warn' | 'critical' | 'unknown' {
  if (percent === null || percent === undefined) return 'unknown'
  if (percent >= 90) return 'critical'
  if (percent >= 75) return 'warn'
  return 'ok'
}

/** Strip directories from an object/library path for display. */
export function fileName(path: string | undefined): string {
  if (!path) return ''
  const i = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  return i >= 0 ? path.slice(i + 1) : path
}

/**
 * Parse a user-typed size: "65536", "0x10000", "64K", "64 KB", "1M", "1.5 MB".
 * Returns null when the text is not a size.
 */
export function parseSizeInput(text: string): number | null {
  const t = text.trim().replace(/[_,\s]/g, '').toLowerCase()
  if (!t) return null
  if (/^0x[0-9a-f]+$/.test(t)) return parseInt(t.slice(2), 16)
  const m = /^(\d+(?:\.\d+)?)(k|kb|kib|m|mb|mib|b)?$/.exec(t)
  if (!m) return null
  const n = parseFloat(m[1])
  const unit = m[2] ?? ''
  const mul = unit.startsWith('k') ? 1024 : unit.startsWith('m') ? 1024 * 1024 : 1
  return Math.round(n * mul)
}
