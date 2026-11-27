import type { KeyLike } from '@/ui/keys'

export { commandKeyAction, isTextEntry } from '@/ui/keys'
export type { KeyLike }

export type EditKeyAction = { kind: 'move'; dx: number; dy: number } | { kind: 'delete' }

const ARROWS: Record<string, { x: number; y: number }> = {
  ArrowRight: { x: 1, y: 0 },
  ArrowLeft: { x: -1, y: 0 },
  ArrowDown: { x: 0, y: 1 },
  ArrowUp: { x: 0, y: -1 },
}

const STEP = 10
const BIG_STEP = 50

/**
 * Alt+arrow moves 10 px and Alt+Shift+arrow 50 px; Delete and Backspace with no modifier delete. Plain arrows are not
 * edits: they move the focus.
 */
export function editKeyAction(e: KeyLike): EditKeyAction | null {
  if (e.altKey && !e.ctrlKey && !e.metaKey && Object.hasOwn(ARROWS, e.key)) {
    const step = e.shiftKey ? BIG_STEP : STEP
    const { x, y } = ARROWS[e.key]
    return { kind: 'move', dx: x * step, dy: y * step }
  }
  if ((e.key === 'Delete' || e.key === 'Backspace') && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
    return { kind: 'delete' }
  }
  return null
}
