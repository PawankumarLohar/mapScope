/** Creates the parse worker (a separate module chunk). The single-file build swaps in factory.single.ts. */
export function createParseWorker(): Worker {
  return new Worker(new URL('./parse.worker.ts', import.meta.url), { type: 'module' })
}
