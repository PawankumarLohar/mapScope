import { KIND_INFO, type SectionKind } from '../../core/index.ts'

/** Pastel fill for a memory kind (CSS variable, theme-aware). */
export function kindFill(kind: SectionKind | 'free'): string {
  return `var(--kind-${kind})`
}

/** Strong "ink" colour for a memory kind: text, legend dots, outlines. */
export function kindInk(kind: SectionKind | 'free'): string {
  return `var(--kind-${kind}-ink)`
}

function hash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/**
 * Stable categorical colour for an arbitrary key (object file, library,
 * section name). Pastel in light mode, muted in dark mode.
 */
export function keyColor(key: string, dark = false): string {
  const h = hash(key)
  const hue = h % 360
  const sat = 52 + ((h >>> 9) % 22)
  const light = dark ? 30 + ((h >>> 17) % 10) : 80 + ((h >>> 17) % 8)
  return `hsl(${hue} ${sat}% ${light}%)`
}

/** Stronger variant of keyColor for strokes/text on top of it. */
export function keyInk(key: string, dark = false): string {
  const h = hash(key)
  const hue = h % 360
  return dark ? `hsl(${hue} 70% 78%)` : `hsl(${hue} 60% 32%)`
}

export function isDarkTheme(): boolean {
  return typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'dark'
}

/** Display label for a kind ("Code", or textbook style "Text (code)"); "free" → "Free" / "Unallocated". */
export function kindLabel(kind: SectionKind | 'free', textbook = false): string {
  if (kind === 'free') return textbook ? 'Unallocated' : 'Free'
  return textbook ? KIND_INFO[kind].textbook : KIND_INFO[kind].label
}

/** Stable hue (0–359) for a key; pair with CSS that picks lightness per theme. */
export function keyHue(key: string): number {
  return hash(key) % 360
}
