/**
 * Recognized by signature; read with the generic reader until a dedicated
 * parser exists (no public sample map was available to build one against).
 */
import { namedFallback } from './generic.ts'

export const renesasParser = namedFallback('renesas')
