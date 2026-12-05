/** Single-file build: the worker is embedded in the page (no second file to ship). */
import InlineParseWorker from './parse.worker.ts?worker&inline'

export function createParseWorker(): Worker {
  return new InlineParseWorker()
}
