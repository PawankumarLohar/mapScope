import type { Analysis, FormatId, LinkMap } from '../core/index.ts'

export interface ParseRequest {
  id: number
  text: string
  fileName: string
  format?: FormatId
}

export type ParseResponse =
  | { id: number; type: 'progress'; fraction: number }
  | { id: number; type: 'done'; map: LinkMap; analysis: Analysis; ms: number }
  | { id: number; type: 'error'; message: string }
