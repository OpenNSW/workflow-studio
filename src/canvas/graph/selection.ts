import type { EditSelection } from '@/domain/workflowEdit/state'
import type { WorkflowLayout } from '@/canvas/graph/layout'
import type { WorkflowGraph } from '@/canvas/graph/workflowGraph'

/** A React Flow element id: `n`, `e` or `r` and the file index; `r` is the box of a collapsed region, by its split's index. */
export type ElementKey = `n${number}` | `e${number}` | `r${number}`

/** A node or edge by file index and id; the id guards against the entry at that index having changed. */
export type CanvasSelection = EditSelection

export type Chosen = NonNullable<CanvasSelection>

export function selectionKey(s: Chosen): ElementKey {
  return s.element === 'node' ? `n${s.index}` : `e${s.index}`
}

/** What a collapsed layout hides and boxes. */
type Collapsed = Pick<WorkflowLayout, 'hidden' | 'regionOf'>

/** The element a selection is drawn as: a node inside a collapsed region is drawn as the region's box. */
export function displayKey(s: Chosen, layout?: Collapsed): ElementKey {
  if (s.element === 'node') {
    const split = layout?.regionOf.get(s.index)
    if (split !== undefined) return `r${split}`
  }
  return selectionKey(s)
}

/**
 * The drawn node or edge a React Flow element id names; null when the id is none or the entry isn't drawn. A region box
 * names the node that starts its region.
 */
export function selectionOfKey(graph: WorkflowGraph, key: string): CanvasSelection {
  const match = /^([nre])(\d+)$/.exec(key)
  if (match === null) return null
  const index = Number(match[2])
  if (match[1] !== 'e') {
    const node = graph.nodeAt(index)
    return node ? { element: 'node', index, id: node.id } : null
  }
  const edge = graph.edgeAt(index) ?? graph.danglingAt(index)
  return edge ? { element: 'edge', index, id: edge.id } : null
}

/** `s` when the drawn entry at its index has exactly its id, else null. */
export function reconcileSelection(graph: WorkflowGraph, s: CanvasSelection): CanvasSelection {
  if (s === null) return null
  const entry = s.element === 'node' ? graph.nodeAt(s.index) : graph.edgeAt(s.index)
  return entry !== undefined && entry.id === s.id ? s : null
}

/**
 * `s` when it names an entry the canvas shows: what `reconcileSelection` keeps, and a dangling edge, which is drawn to a
 * stand-in for its missing node.
 */
export function reconcileShown(graph: WorkflowGraph, s: CanvasSelection): CanvasSelection {
  if (s === null) return null
  const dangling = s.element === 'edge' ? graph.danglingAt(s.index) : undefined
  return dangling !== undefined && dangling.id === s.id ? s : reconcileSelection(graph, s)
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

/**
 * Drawn nodes in file order, then drawn edges in file order, a dangling edge among them at its file index. With a
 * collapsed layout, a region's box stands where its split would be, as the split, and the nodes and edges the layout
 * doesn't draw are left out.
 */
export function focusOrder(
  graph: WorkflowGraph,
  layout?: Collapsed & Pick<WorkflowLayout, 'routes' | 'regionBoxes'>,
): Chosen[] {
  const boxes = new Set(layout?.regionBoxes.map((b) => b.split))
  const drawn = (index: number) => layout === undefined || !layout.hidden.has(index) || boxes.has(index)
  return [
    ...graph.nodes.filter((n) => drawn(n.index)).map((n): Chosen => ({ element: 'node', index: n.index, id: n.id })),
    ...[...graph.edges, ...graph.danglingEdges]
      .filter((e) => layout === undefined || layout.routes.has(e.index))
      .sort((a, b) => a.index - b.index)
      .map((e): Chosen => ({ element: 'edge', index: e.index, id: e.id })),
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
