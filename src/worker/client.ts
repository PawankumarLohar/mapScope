/**
 * Promise wrapper around the parse worker. Falls back to parsing on the main
 * thread when workers are unavailable (e.g. some file:// contexts).
 */
import { analyze, parseLinkMap, type Analysis, type FormatId, type LinkMap } from '../core/index.ts'
import type { ParseRequest, ParseResponse } from './protocol.ts'
import { createParseWorker } from './factory.ts'

export interface ParseOutput {
  map: LinkMap
  analysis: Analysis
  ms: number
}

let worker: Worker | null = null
let workerBroken = false
let nextId = 1
const pending = new Map<number, { resolve: (o: ParseOutput) => void; reject: (e: Error) => void; onProgress?: (f: number) => void }>()

function getWorker(): Worker | null {
  if (workerBroken) return null
  if (worker) return worker
  try {
    worker = createParseWorker()
    worker.onmessage = (e: MessageEvent<ParseResponse>) => {
      const msg = e.data
      const p = pending.get(msg.id)
      if (!p) return
      if (msg.type === 'progress') p.onProgress?.(msg.fraction)
      else if (msg.type === 'done') {
        pending.delete(msg.id)
        p.resolve({ map: msg.map, analysis: msg.analysis, ms: msg.ms })
      } else {
        pending.delete(msg.id)
        p.reject(new Error(msg.message))
      }
    }
    worker.onerror = () => {
      workerBroken = true
      worker = null
      for (const [id, p] of pending) {
        pending.delete(id)
        p.reject(new Error('__worker_failed__'))
      }
    }
    return worker
  } catch {
    workerBroken = true
    return null
  }
}

function parseOnMainThread(text: string, fileName: string, format?: FormatId): Promise<ParseOutput> {
  return new Promise((resolve, reject) => {
    /* yield first so the UI can show its "Analyzing…" state */
    setTimeout(() => {
      const t0 = performance.now()
      try {
        const map = parseLinkMap(text, fileName, { format })
        resolve({ map, analysis: analyze(map), ms: performance.now() - t0 })
      } catch (e) {
        reject(e instanceof Error ? e : new Error(String(e)))
      }
    }, 30)
  })
}

export async function parseInBackground(
  text: string,
  fileName: string,
  options: { format?: FormatId; onProgress?: (f: number) => void } = {},
): Promise<ParseOutput> {
  const w = getWorker()
  if (!w) return parseOnMainThread(text, fileName, options.format)
  const id = nextId++
  const req: ParseRequest = { id, text, fileName, format: options.format }
  try {
    return await new Promise<ParseOutput>((resolve, reject) => {
      pending.set(id, { resolve, reject, onProgress: options.onProgress })
      w.postMessage(req)
    })
  } catch (e) {
    if (e instanceof Error && e.message === '__worker_failed__') return parseOnMainThread(text, fileName, options.format)
    throw e
  }
}
