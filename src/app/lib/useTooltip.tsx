import { useCallback, useState, type ReactNode } from 'react'
import { TooltipCard, type TipState } from '../components/Tooltip.tsx'

/**
 * Cursor-following tooltip rendered in a portal (frosted glass card).
 *
 *   const tip = useTooltip()
 *   <rect onMouseMove={(e) => tip.show(<TipBody … />, e)} onMouseLeave={tip.hide} />
 *   {tip.node}
 */
export function useTooltip() {
  const [state, setState] = useState<TipState | null>(null)
  const show = useCallback((content: ReactNode, e: { clientX: number; clientY: number }) => {
    setState({ content, x: e.clientX, y: e.clientY })
  }, [])
  const hide = useCallback(() => setState(null), [])
  const node = state ? <TooltipCard {...state} /> : null
  return { show, hide, node, visible: state !== null }
}
