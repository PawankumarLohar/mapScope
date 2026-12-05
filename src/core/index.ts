/**
 * MapScope core — public API. Framework-free; runs in browsers, Web Workers and Node ≥ 22.18.
 *
 *   import { parseLinkMap, analyze } from './core/index.ts'
 *   const map = parseLinkMap(text, 'firmware.map')
 *   const analysis = analyze(map)
 */
export * from './model.ts'
export { KIND_INFO, TEXTBOOK_ORDER, REGION_KIND_LABEL, defaultAlloc } from './kinds.ts'
export { classifySection, classifySectionName, classifyAttributes, classifyRegion } from './classify.ts'
export { finalize, findRegion } from './finalize.ts'
export { analyze, sectionRuns, effectiveSection, evaluateQuery, type SectionRun } from './analyze.ts'
export { PARSERS, DETECT_THRESHOLD, detectFormat, getParser, parseLinkMap, type Detection, type ParseOptions } from './registry.ts'
export { diffMaps, type MapDiff, type DiffEntry, type DiffStatus, type RegionDiff } from './diff.ts'
