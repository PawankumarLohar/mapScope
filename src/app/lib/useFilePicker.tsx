import { useRef } from 'react'

/** Accepted extensions for map files (most toolchains use .map; some use .xmap/.m51/.lst/.txt). */
export const MAP_ACCEPT = '.map,.txt,.lst,.xmap,.m51,.mem,text/plain'

/**
 * Hidden file input + an `open()` that shows the system file picker.
 * Render `input` somewhere in the component tree.
 */
export function useFilePicker(onFile: (f: File) => void, testId?: string) {
  const ref = useRef<HTMLInputElement>(null)
  const input = (
    <input
      ref={ref}
      type="file"
      accept={MAP_ACCEPT}
      hidden
      data-baseline-input={testId === 'baseline' ? '' : undefined}
      onChange={(e) => {
        const f = e.target.files?.[0]
        if (f) onFile(f)
        e.target.value = ''
      }}
    />
  )
  return { open: () => ref.current?.click(), input }
}
