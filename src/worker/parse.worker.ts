import { analyze, parseLinkMap } from '../core/index.ts'
import type { ParseRequest, ParseResponse } from './protocol.ts'

const ctx = self as unknown as { postMessage(message: ParseResponse): void; onmessage: ((e: MessageEvent<ParseRequest>) => void) | null }

ctx.onmessage = (e) => {
  const { id, text, fileName, format } = e.data
  const t0 = performance.now()
  try {
    let last = 0
    const map = parseLinkMap(text, fileName, {
      format,
      progress: (fraction) => {
        if (fraction - last >= 0.05 || fraction >= 1) {
          last = fraction
          ctx.postMessage({ id, type: 'progress', fraction })
        }
      },
    })
    const analysis = analyze(map)
    ctx.postMessage({ id, type: 'done', map, analysis, ms: performance.now() - t0 })
  } catch (err) {
    ctx.postMessage({ id, type: 'error', message: err instanceof Error ? err.message : String(err) })
  }
}
