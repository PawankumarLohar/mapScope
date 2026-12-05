import { Search, X } from 'lucide-react'
import styles from './SearchField.module.css'

/** Rounded search input with a magnifier and a clear button. */
export function SearchField({
  value,
  onChange,
  placeholder = 'Search',
  className,
  autoFocus,
  'aria-label': ariaLabel,
}: {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  className?: string
  autoFocus?: boolean
  'aria-label'?: string
}) {
  return (
    <label className={`${styles.field} ${className ?? ''}`}>
      <Search size={15} className={styles.icon} aria-hidden="true" />
      <input
        type="search"
        className={styles.input}
        value={value}
        placeholder={placeholder}
        aria-label={ariaLabel ?? placeholder}
        autoFocus={autoFocus}
        spellCheck={false}
        autoComplete="off"
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && value) {
            e.stopPropagation()
            onChange('')
          }
        }}
      />
      {value && (
        <button type="button" className={styles.clear} onClick={() => onChange('')} aria-label="Clear search">
          <X size={11} strokeWidth={3} />
        </button>
      )}
    </label>
  )
}
