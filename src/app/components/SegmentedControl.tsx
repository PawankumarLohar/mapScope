import type { ReactNode } from 'react'

export interface SegmentOption<T extends string> {
  value: T
  label: ReactNode
  title?: string
}

/** iOS-style segmented control (styles: `.segmented` in global.css). */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  className,
  ...rest
}: {
  options: readonly SegmentOption<T>[]
  value: T
  onChange: (value: T) => void
  className?: string
  'aria-label': string
}) {
  return (
    <div className={`segmented ${className ?? ''}`} role="group" aria-label={rest['aria-label']}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} title={o.title} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}
