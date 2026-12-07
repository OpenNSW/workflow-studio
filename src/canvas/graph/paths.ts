import type { CanvasSelection } from '@/canvas/graph/selection'
import type { WorkflowGraph } from '@/canvas/graph/workflowGraph'

export interface PathHighlight {
  /** File indices of the nodes on the paths, including the selected one. */
  nodes: ReadonlySet<number>
  /** File indices of the edges on the paths. */
  edges: ReadonlySet<number>
}

/** The edges a depth-first walk from each START (in file order, then from any node left over) reaches back to a node on its own path. */
function backEdges(graph: WorkflowGraph): Set<number> {
  const out = new Map<number, { edge: number; to: number }[]>()
  for (const e of graph.edges) out.set(e.source, [...(out.get(e.source) ?? []), { edge: e.index, to: e.target }])
  const back = new Set<number>()
  const done = new Set<number>()
  const onPath = new Set<number>()
  const walk = (root: number): void => {
    if (done.has(root)) return
    const stack: { node: number; next: number }[] = [{ node: root, next: 0 }]
    onPath.add(root)
    while (stack.length > 0) {
      const top = stack[stack.length - 1]
      const edges = out.get(top.node) ?? []
      if (top.next >= edges.length) {
        stack.pop()
        onPath.delete(top.node)
        done.add(top.node)
        continue
      }
      const { edge, to } = edges[top.next++]
      if (onPath.has(to)) back.add(edge)
      else if (!done.has(to)) {
        onPath.add(to)
        stack.push({ node: to, next: 0 })
      }
    }
  }
  const starts = graph.nodes.filter((n) => n.type === 'START')
  for (const n of starts) walk(n.index)
  for (const n of graph.nodes) walk(n.index)
  return back
}

/** The nodes and edges reached from `from` along `next`, leaving out the edges in `skip`. */
function reach(
  from: number,
  next: ReadonlyMap<number, { edge: number; node: number }[]>,
  skip: ReadonlySet<number>,
  into: { nodes: Set<number>; edges: Set<number> },
): void {
  const pending = [from]
  while (pending.length > 0) {
    const at = pending.pop() as number
    for (const { edge, node } of next.get(at) ?? []) {
      if (skip.has(edge)) continue
      into.edges.add(edge)
      if (!into.nodes.has(node)) {
        into.nodes.add(node)
        pending.push(node)
      }
    }
  }
}

/**
 * The paths through the selected node or edge: everything upstream and downstream of it, without the edges that loop
 * back to an earlier node. Null when nothing is selected or the selection isn't drawn.
 */
export function pathThrough(graph: WorkflowGraph, selection: CanvasSelection): PathHighlight | null {
  if (selection === null) return null
  const forward = new Map<number, { edge: number; node: number }[]>()
  const reverse = new Map<number, { edge: number; node: number }[]>()
  for (const e of graph.edges) {
    forward.set(e.source, [...(forward.get(e.source) ?? []), { edge: e.index, node: e.target }])
    reverse.set(e.target, [...(reverse.get(e.target) ?? []), { edge: e.index, node: e.source }])
  }
  const back = backEdges(graph)
  const found = { nodes: new Set<number>(), edges: new Set<number>() }
  let ahead: number
  let behind: number
  if (selection.element === 'node') {
    if (graph.nodeAt(selection.index) === undefined) return null
    ahead = behind = selection.index
    found.nodes.add(selection.index)
  } else {
    const edge = graph.edgeAt(selection.index)
    if (edge === undefined) return null
    ahead = edge.target
    behind = edge.source
    found.nodes.add(edge.source)
    found.nodes.add(edge.target)
    found.edges.add(edge.index)
  }
  reach(ahead, forward, back, found)
  reach(behind, reverse, back, found)
  return found
}

/** How many steps upstream and downstream focus mode keeps bright. */
export const FOCUS_STEPS = 2

/** Adds the nodes and edges at most `steps` edges from `from` along `next` to `into`. */
function reachWithin(
  from: number,
  steps: number,
  next: ReadonlyMap<number, { edge: number; node: number }[]>,
  into: { nodes: Set<number>; edges: Set<number> },
): void {
  let frontier = [from]
  for (let step = 0; step < steps && frontier.length > 0; step++) {
    const after: number[] = []
    for (const at of frontier) {
      for (const { edge, node } of next.get(at) ?? []) {
        into.edges.add(edge)
        if (!into.nodes.has(node)) {
          into.nodes.add(node)
          after.push(node)
        }
      }
    }
    frontier = after
  }
}

/**
 * What focus mode keeps bright around the selected node or edge: the nodes and edges at most `steps` edges upstream or
 * downstream of it, loops included. Null when nothing is selected or the selection isn't drawn.
 */
export function neighbourhood(
  graph: WorkflowGraph,
  selection: CanvasSelection,
  steps = FOCUS_STEPS,
): PathHighlight | null {
  if (selection === null) return null
  const forward = new Map<number, { edge: number; node: number }[]>()
  const reverse = new Map<number, { edge: number; node: number }[]>()
  for (const e of graph.edges) {
    forward.set(e.source, [...(forward.get(e.source) ?? []), { edge: e.index, node: e.target }])
    reverse.set(e.target, [...(reverse.get(e.target) ?? []), { edge: e.index, node: e.source }])
  }
  const found = { nodes: new Set<number>(), edges: new Set<number>() }
  let ahead: number
  let behind: number
  let left = steps
  if (selection.element === 'node') {
    if (graph.nodeAt(selection.index) === undefined) return null
    ahead = behind = selection.index
    found.nodes.add(selection.index)
  } else {
    const edge = graph.edgeAt(selection.index)
    if (edge === undefined) return null
    ahead = edge.target
    behind = edge.source
    found.nodes.add(edge.source)
    found.nodes.add(edge.target)
    found.edges.add(edge.index)
    // The edge itself is the first step each way.
    left = Math.max(0, steps - 1)
  }
  reachWithin(ahead, left, forward, found)
  reachWithin(behind, left, reverse, found)
  return found
}
