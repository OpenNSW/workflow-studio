import type { EditSelection } from '@/domain/workflowEdit/state'
import type { WorkflowGraph } from '@/canvas/graph/workflowGraph'

/** A React Flow element id: `n` or `e` and the file index. */
export type ElementKey = `n${number}` | `e${number}`

/** A node or edge by file index and id; the id guards against the entry at that index having changed. */
export type CanvasSelection = EditSelection

export type Chosen = NonNullable<CanvasSelection>

export function selectionKey(s: Chosen): ElementKey {
  return s.element === 'node' ? `n${s.index}` : `e${s.index}`
}

/** The drawn node or edge a React Flow element id names; null when the id is none or the entry isn't drawn. */
export function selectionOfKey(graph: WorkflowGraph, key: string): CanvasSelection {
  const match = /^([ne])(\d+)$/.exec(key)
  if (match === null) return null
  const index = Number(match[2])
  if (match[1] === 'n') {
    const node = graph.nodeAt(index)
    return node ? { element: 'node', index, id: node.id } : null
  }
  const edge = graph.edgeAt(index)
  return edge ? { element: 'edge', index, id: edge.id } : null
}

/** `s` when the drawn entry at its index has exactly its id, else null. */
export function reconcileSelection(graph: WorkflowGraph, s: CanvasSelection): CanvasSelection {
  if (s === null) return null
  const entry = s.element === 'node' ? graph.nodeAt(s.index) : graph.edgeAt(s.index)
  return entry !== undefined && entry.id === s.id ? s : null
}

export type CanvasKeyAction =
  'next' | 'previous' | 'first' | 'last' | 'select' | 'activate' | 'clear' | 'zoom-in' | 'zoom-out' | 'fit'

const KEY_ACTIONS: Record<string, CanvasKeyAction> = {
  ArrowRight: 'next',
  ArrowDown: 'next',
  ArrowLeft: 'previous',
  ArrowUp: 'previous',
  Home: 'first',
  End: 'last',
  ' ': 'select',
  Enter: 'activate',
  Escape: 'clear',
  '+': 'zoom-in',
  '=': 'zoom-in',
  '-': 'zoom-out',
  '0': 'fit',
}

/**
 * The canvas action for a key. A key with Ctrl, Meta or Alt held is none, which leaves Alt+arrow free for moving a
 * node. Shift is ignored only for `+`, which needs it on many keyboards.
 */
export function canvasKeyAction(
  e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>,
): CanvasKeyAction | null {
  if (e.ctrlKey || e.metaKey || e.altKey) return null
  if (e.shiftKey && e.key !== '+') return null
  return Object.hasOwn(KEY_ACTIONS, e.key) ? KEY_ACTIONS[e.key] : null
}

/** Drawn nodes in file order, then drawn edges in file order. */
export function focusOrder(graph: WorkflowGraph): Chosen[] {
  return [
    ...graph.nodes.map((n): Chosen => ({ element: 'node', index: n.index, id: n.id })),
    ...graph.edges.map((e): Chosen => ({ element: 'edge', index: e.index, id: e.id })),
  ]
}

/** The element a movement action lands on; `current` for any other action, or when `order` is empty. */
export function moveFocus(order: Chosen[], current: CanvasSelection, action: CanvasKeyAction): CanvasSelection {
  if (order.length === 0) return current
  const at = current === null ? -1 : order.findIndex((o) => o.element === current.element && o.index === current.index)
  switch (action) {
    case 'first':
      return order[0]
    case 'last':
      return order[order.length - 1]
    case 'next':
      return order[Math.min(at + 1, order.length - 1)]
    case 'previous':
      return order[at <= 0 ? 0 : at - 1]
    default:
      return current
  }
}
