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
type Collapsed = Pick<WorkflowLayout, 'hidden' | 'regionOf'> & Partial<Pick<WorkflowLayout, 'mergedInto'>>

/**
 * The element a selection is drawn as: a node inside a collapsed region is drawn as the region's box, and an edge drawn
 * as one with others is drawn as that edge.
 */
export function displayKey(s: Chosen, layout?: Collapsed): ElementKey {
  if (s.element === 'node') {
    const split = layout?.regionOf.get(s.index)
    if (split !== undefined) return `r${split}`
  } else {
    const into = layout?.mergedInto?.get(s.index)
    if (into !== undefined) return `e${into}`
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

/**
 * `s` when the drawn entry at its index has exactly its id, else null. The canvas itself uses `shownSelection`, which also
 * keeps a dangling edge; this stricter check has no production caller and is kept for the acceptance test of #2.
 */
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

export type Direction = 'right' | 'left' | 'up' | 'down'

export type CanvasKeyAction =
  | Direction
  | 'edge-out'
  | 'edge-in'
  | 'first'
  | 'last'
  | 'select'
  | 'activate'
  | 'clear'
  | 'zoom-in'
  | 'zoom-out'
  | 'fit'

const KEY_ACTIONS: Record<string, CanvasKeyAction> = {
  ArrowRight: 'right',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowUp: 'up',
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
 * The canvas action for a key. A key with Ctrl, Meta or Alt held is none, which leaves Alt+arrow and Alt+Shift+arrow free
 * for moving a node. Shift+→ and Shift+← move to an edge; Shift changes no other key but `+`, which needs it on many
 * keyboards.
 */
export function canvasKeyAction(
  e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>,
): CanvasKeyAction | null {
  if (e.ctrlKey || e.metaKey || e.altKey) return null
  if (e.shiftKey) {
    if (e.key === 'ArrowRight') return 'edge-out'
    if (e.key === 'ArrowLeft') return 'edge-in'
    if (e.key !== '+') return null
  }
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

/** Where Home and End go: the first and the last node of `order`. `current` for any other action, or when `order` has no node. */
export function moveFocus(order: Chosen[], current: CanvasSelection, action: CanvasKeyAction): CanvasSelection {
  const nodes = order.filter((o) => o.element === 'node')
  if (nodes.length === 0) return current
  switch (action) {
    case 'first':
      return nodes[0]
    case 'last':
      return nodes[nodes.length - 1]
    default:
      return current
  }
}

type Placement = Pick<WorkflowLayout, 'byIndex' | 'routes' | 'regionBoxes' | 'hidden' | 'regionOf'>

interface Spot {
  x: number
  y: number
  width: number
}

/** The ends of the edge at `index` as the nodes drawn for them (a hidden node is its region's split); null for a missing end. */
function endsOf(
  graph: WorkflowGraph,
  layout: Placement,
  index: number,
): { source: number | null; target: number | null } {
  const drawn = (node: number): number => layout.regionOf.get(node) ?? node
  const edge = graph.edgeAt(index)
  if (edge !== undefined) return { source: drawn(edge.source), target: drawn(edge.target) }
  const dangling = graph.danglingAt(index)
  if (dangling === undefined) return { source: null, target: null }
  return dangling.anchorEnd === 'source'
    ? { source: drawn(dangling.anchor), target: null }
    : { source: null, target: drawn(dangling.anchor) }
}

function spotOf(layout: Placement, node: number): Spot | undefined {
  const box = layout.byIndex.get(node)
  if (box !== undefined) return box
  return layout.regionBoxes.find((b) => b.split === node)
}

/**
 * Where an arrow key goes from `from`, over the nodes and edges of `order` (see `focusOrder`); null means stay. On a node,
 * → follows the first out-edge whose target lies to the right, else the first out-edge, and ← the first in-edge;
 * Shift+→ and Shift+← pick the first out- or in-edge itself; ↑ and ↓ go to the nearest node in the same column. A node with
 * no edge that way goes to the nearest drawn node in that direction. On an edge, → goes to its target, ← to its source, and
 * ↑ and ↓ to the other out-edges of its source. A node inside a collapsed region counts as the region's split.
 */
export function spatialMove(
  graph: WorkflowGraph,
  layout: Placement,
  order: readonly Chosen[],
  from: Chosen,
  dir: Direction | 'edge-out' | 'edge-in',
): Chosen | null {
  const nodes = order.filter((o) => o.element === 'node')
  const edges = order
    .filter((o) => o.element === 'edge')
    .map((chosen) => ({ chosen, ...endsOf(graph, layout, chosen.index) }))
  const nodeChosen = (index: number | null): Chosen | null =>
    index === null ? null : (nodes.find((n) => n.index === index) ?? null)

  if (from.element === 'edge') {
    const here = edges.find((e) => e.chosen.index === from.index)
    if (here === undefined) return null
    if (dir === 'right') return nodeChosen(here.target)
    if (dir === 'left') return nodeChosen(here.source)
    if (dir === 'up' || dir === 'down') {
      const siblings = edges.filter((e) => here.source !== null && e.source === here.source)
      const at = siblings.indexOf(here)
      return siblings[dir === 'down' ? at + 1 : at - 1]?.chosen ?? null
    }
    return null
  }

  const at = layout.regionOf.get(from.index) ?? from.index
  const outs = edges.filter((e) => e.source === at)
  const ins = edges.filter((e) => e.target === at)
  if (dir === 'edge-out') return outs[0]?.chosen ?? null
  if (dir === 'edge-in') return ins[0]?.chosen ?? null

  const here = spotOf(layout, at)
  if (here === undefined) return null
  if (dir === 'right') {
    const forward = outs.find((e) => e.target !== null && (spotOf(layout, e.target)?.x ?? -Infinity) > here.x)
    const to = nodeChosen((forward ?? outs.find((e) => e.target !== null))?.target ?? null)
    if (to !== null) return to
  } else if (dir === 'left') {
    const to = nodeChosen(ins.find((e) => e.source !== null)?.source ?? null)
    if (to !== null) return to
  }
  const vertical = dir === 'up' || dir === 'down'
  const candidates = nodes
    .filter((n) => n.index !== at)
    .map((n) => ({ n, spot: spotOf(layout, n.index) }))
    .filter((c): c is { n: Chosen; spot: Spot } => c.spot !== undefined)
    .filter(({ spot }) => {
      switch (dir) {
        case 'right':
          return spot.x > here.x
        case 'left':
          return spot.x < here.x
        case 'down':
          return spot.y > here.y
        default:
          return spot.y < here.y
      }
    })
  const hasEdges = outs.length + ins.length > 0
  const sameColumn = candidates.filter(({ spot }) => Math.abs(spot.x - here.x) <= here.width / 2)
  const pool = vertical && hasEdges && sameColumn.length > 0 ? sameColumn : candidates
  let best: Chosen | null = null
  let bestDistance = Infinity
  for (const { n, spot } of pool) {
    const distance = Math.hypot(spot.x - here.x, spot.y - here.y)
    if (distance < bestDistance) {
      best = n
      bestDistance = distance
    }
  }
  return best
}
