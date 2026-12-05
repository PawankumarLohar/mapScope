/**
 * A hand-lettered explainer, like a page from an illustrated science book:
 * felt-tip lettering with lines that step inwards and a few watercolour brush
 * flecks at the edge.
 */
import { useId } from 'react'
import styles from './HandNote.module.css'

export interface HandLine {
  text: string
  /** Inset of the line in "steps" (each about one word wide). */
  indent?: number
}

export interface HandParagraph {
  lines: HandLine[]
}

/** Tiny deterministic random sequence so the sketch looks the same on every render. */
function rand(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0
    return (s & 0xffff) / 0xffff
  }
}

/** Light-blue watercolour brush flecks running down the right edge of their (positioned) container. */
export function BrushFlecks({ seed = 11, className }: { seed?: number; className?: string }) {
  const filter = `wash-${useId().replace(/:/g, '')}`
  const r = rand(seed)
  /* longer, thin streaks that run off the edge of the page */
  const flecks = Array.from({ length: 18 }, (_, i) => ({
    x: 26 + r() * 34,
    y: 14 + i * 26 + r() * 12,
    w: 22 + r() * 46,
    h: 2.5 + r() * 4.5,
    rot: -12 + r() * 14,
    o: 0.22 + r() * 0.45,
  }))
  return (
    <svg className={`${styles.flecks} ${className ?? ''}`} viewBox="0 0 80 500" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <filter id={filter} x="-20%" y="-20%" width="140%" height="140%">
          <feTurbulence type="fractalNoise" baseFrequency="0.25" numOctaves="3" seed="8" result="noise" />
          <feDisplacementMap in="SourceGraphic" in2="noise" scale="7" result="rough" />
          <feGaussianBlur in="rough" stdDeviation="0.8" />
        </filter>
      </defs>
      <g filter={`url(#${filter})`}>
        {flecks.map((f, i) => (
          <rect key={i} x={f.x} y={f.y} width={f.w} height={f.h} rx={f.h / 2} transform={`rotate(${f.rot.toFixed(1)} ${f.x} ${f.y})`} fillOpacity={f.o} />
        ))}
      </g>
    </svg>
  )
}

/**
 * `bare`: no paper card of its own (for placing the lettering on an existing
 * page, next to a figure); `flecks`: draw the brush flecks at the right edge.
 */
export function HandNote({ paragraphs, label, bare = false, flecks = true }: { paragraphs: HandParagraph[]; label: string; bare?: boolean; flecks?: boolean }) {
  return (
    <figure className={`${styles.note} ${bare ? styles.bare : ''}`} aria-label={label}>
      {flecks && <BrushFlecks />}
      {paragraphs.map((p, i) => (
        <div key={i} className={styles.paragraph}>
          <p className={styles.text}>
            {p.lines.map((l, j) => (
              <span key={j} className={styles.line} style={{ ['--indent' as string]: l.indent ?? 0 }}>
                {l.text}{' '}
              </span>
            ))}
          </p>
        </div>
      ))}
    </figure>
  )
}
