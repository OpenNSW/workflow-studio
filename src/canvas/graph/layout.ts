import { Graph, layout as dagreLayout, type EdgeLabel, type GraphLabel, type NodeLabel } from '@dagrejs/dagre'
import type { NodePosition } from '@/domain/editorMeta'
import { CONDITION_DISPLAY_MAX } from '@/canvas/graph/format'
import { isClear, routeAround, searchRoute, simplify } from '@/canvas/graph/orthogonal'
import type { NodeKind, WorkflowGraph } from '@/canvas/graph/workflowGraph'

/** The lowest zoom React Flow allows; the largest real workflow fits at about 0.05. */
export const CANVAS_MIN_ZOOM = 0.02

/** Below this zoom node and edge text is left out. */
export const LOW_DETAIL_ZOOM = 0.35

export interface Point {
  x: number
  y: number
}

/** A node's placement. `x` and `y` are the centre. */
export interface NodeBox {
  index: number
  id: string
  x: number
  y: number
  width: number
  height: number
  placed: 'stored' | 'auto'
}

/** `points` start at the source's right handle and end at the target's left. */
export interface EdgeRoute {
  points: Point[]
  label: Point
  kind: 'direct' | 'back'
}

export interface WorkflowLayout {
  boxes: NodeBox[]
  byIndex: ReadonlyMap<number, NodeBox>
  /** By edge index. */
  routes: ReadonlyMap<number, EdgeRoute>
  /** Everything drawn: the boxes, the routes and the edge labels. */
  bounds: { minX: number; minY: number; maxX: number; maxY: number }
}

export interface Size {
  width: number
  height: number
}

const SIZES: Record<NodeKind, Size> = {
  START: { width: 120, height: 48 },
  END: { width: 120, height: 48 },
  TASK: { width: 240, height: 72 },
  SPLIT_TASK: { width: 240, height: 72 },
  unknown: { width: 240, height: 72 },
  GATEWAY: { width: 200, height: 64 },
  TIMER: { width: 200, height: 64 },
  SIGNALING: { width: 200, height: 64 },
}

const OVERLAP_MARGIN = 8
const SHIFT_GAP = 40
const GRID_COLUMNS = 4
const GRID_PITCH = { x: 280, y: 120 }
const LOOP_CLEARANCE = 24
const LOOP_DROP = 32
const LOOP_LANE = 20
const LABEL_CHAR_WIDTH = 7
const LABEL_HEIGHT = 20

export function nodeSize(kind: NodeKind): Size {
  return SIZES[kind]
}

function overlapping(a: NodeBox, b: NodeBox, margin: number): boolean {
  return (
    Math.abs(a.x - b.x) * 2 < a.width + b.width + margin * 2 &&
    Math.abs(a.y - b.y) * 2 < a.height + b.height + margin * 2
  )
}

/** Dagre's node centres by node index, or null when dagre throws. Edge labels take part so conditions get room. */
function runDagre(graph: WorkflowGraph): Map<number, Point> | null {
  try {
    const g = new Graph<GraphLabel, NodeLabel, EdgeLabel>({ multigraph: true })
    g.setGraph({ rankdir: 'LR', nodesep: 40, ranksep: 80, edgesep: 20, marginx: 40, marginy: 40 })
    g.setDefaultEdgeLabel(() => ({}))
    for (const n of graph.nodes) g.setNode(`n${n.index}`, { ...nodeSize(n.kind) })
    for (const e of graph.edges) {
      if (e.source === e.target) continue
      const chars = e.condition === null ? 0 : Math.min(CONDITION_DISPLAY_MAX, Array.from(e.condition).length)
      g.setEdge(
        `n${e.source}`,
        `n${e.target}`,
        chars === 0 ? {} : { width: chars * LABEL_CHAR_WIDTH, height: LABEL_HEIGHT },
        `e${e.index}`,
      )
    }
    dagreLayout(g)
    const centres = new Map<number, Point>()
    for (const n of graph.nodes) {
      const placed = g.node(`n${n.index}`)
      if (!Number.isFinite(placed.x) || !Number.isFinite(placed.y)) return null
      centres.set(n.index, { x: Math.round(placed.x ?? 0), y: Math.round(placed.y ?? 0) })
    }
    return centres
  } catch {
    return null
  }
}

function gridCentre(position: number): Point {
  return { x: (position % GRID_COLUMNS) * GRID_PITCH.x, y: Math.floor(position / GRID_COLUMNS) * GRID_PITCH.y }
}

interface Placement {
  boxes: NodeBox[]
}

function hasPosition(position: NodePosition | undefined): position is NodePosition {
  return position !== undefined && Number.isFinite(position.x) && Number.isFinite(position.y)
}

function placeNodes(graph: WorkflowGraph, stored: ReadonlyMap<string, NodePosition>): Placement {
  // Dagre only places the nodes with no stored centre, so it is not run when every node has one.
  const dagre = graph.nodes.every((n) => hasPosition(stored.get(n.id))) ? null : runDagre(graph)
  const boxes = new Map<number, NodeBox>()
  const box = (index: number, id: string, kind: NodeKind, at: Point, placed: NodeBox['placed']): NodeBox => ({
    index,
    id,
    ...at,
    ...nodeSize(kind),
    placed,
  })
  for (const n of graph.nodes) {
    const position = stored.get(n.id)
    if (hasPosition(position)) {
      boxes.set(n.index, box(n.index, n.id, n.kind, { x: position.x, y: position.y }, 'stored'))
    }
  }
  graph.nodes.forEach((n, position) => {
    if (boxes.has(n.index)) return
    const at = dagre?.get(n.index) ?? gridCentre(position)
    const placed = box(n.index, n.id, n.kind, at, 'auto')
    const taken = [...boxes.values()]
    while (taken.some((other) => overlapping(placed, other, OVERLAP_MARGIN))) {
      placed.y += placed.height + SHIFT_GAP
    }
    boxes.set(n.index, placed)
  })
  return { boxes: [...boxes.values()].sort((a, b) => a.index - b.index) }
}

interface Span {
  from: number
  to: number
}

const spansOverlap = (a: Span, b: Span): boolean => a.from <= b.to && b.from <= a.to

/** Half the width of an edge's label (its condition pill and order badge); null when it has neither. */
function labelReach(condition: string | null, order: number | null): number | null {
  if (condition === null && order === null) return null
  const pill =
    condition === null ? 0 : Math.min(CONDITION_DISPLAY_MAX, Array.from(condition).length) * LABEL_CHAR_WIDTH + 14
  return pill / 2 + (order === null ? 0 : 28)
}

/** The middle segment of a three-segment route, else the longest segment; the point itself for a route of one. */
function labelPoint(points: Point[]): Point {
  if (points.length < 2) return points[0] ?? { x: 0, y: 0 }
  let best = 0
  if (points.length === 4) best = 1
  else {
    let longest = -1
    for (let i = 0; i + 1 < points.length; i++) {
      const length = Math.abs(points[i + 1].x - points[i].x) + Math.abs(points[i + 1].y - points[i].y)
      if (length > longest) {
        longest = length
        best = i
      }
    }
  }
  return { x: (points[best].x + points[best + 1].x) / 2, y: (points[best].y + points[best + 1].y) / 2 }
}

function routeEdges(graph: WorkflowGraph, placement: Placement, byIndex: Map<number, NodeBox>): Map<number, EdgeRoute> {
  const routes = new Map<number, EdgeRoute>()
  const loops: Span[] = []
  for (const e of graph.edges) {
    const s = byIndex.get(e.source)
    const t = byIndex.get(e.target)
    if (!s || !t) continue
    const sR: Point = { x: s.x + s.width / 2, y: s.y }
    const tL: Point = { x: t.x - t.width / 2, y: t.y }

    if (t.x <= s.x) {
      const span: Span = { from: tL.x - LOOP_CLEARANCE, to: sR.x + LOOP_CLEARANCE }
      const lane = loops.filter((other) => spansOverlap(other, span)).length
      loops.push(span)
      const bottom = Math.max(
        ...placement.boxes
          .filter((b) => spansOverlap({ from: b.x - b.width / 2, to: b.x + b.width / 2 }, span))
          .map((b) => b.y + b.height / 2),
      )
      const y0 = bottom + LOOP_DROP + LOOP_LANE * lane
      const fixed = [
        sR,
        { x: sR.x + LOOP_CLEARANCE, y: sR.y },
        { x: sR.x + LOOP_CLEARANCE, y: y0 },
        { x: tL.x - LOOP_CLEARANCE, y: y0 },
        { x: tL.x - LOOP_CLEARANCE, y: tL.y },
        tL,
      ]
      let points = fixed
      let label: Point = { x: (sR.x + tL.x) / 2, y: y0 }
      if (!isClear(fixed, placement.boxes)) {
        // A box stands in the loop's legs. Leave the source and enter the target by their stubs and search between
        // them; when a neighbour is too close for a stub, search between the handles themselves.
        const viaStubs = searchRoute(fixed[1], fixed[4], placement.boxes, false)
        const stubbed = viaStubs === null ? null : simplify([sR, ...viaStubs, tL])
        const detour =
          stubbed !== null && isClear(stubbed, placement.boxes)
            ? stubbed
            : [searchRoute(sR, tL, placement.boxes)].find((c) => c !== null && isClear(c, placement.boxes))
        if (detour) {
          points = detour
          label = labelPoint(detour)
        }
      }
      routes.set(e.index, { kind: 'back', points, label })
      continue
    }

    const points = routeAround(sR, tL, placement.boxes)
    routes.set(e.index, { kind: 'direct', points, label: labelPoint(points) })
  }
  return routes
}

/**
 * Places every drawn node and routes every drawn edge. Stored centres are taken as they are; the rest come from a
 * left-to-right layered layout, nudged down until they overlap no placed node.
 */
export function layoutWorkflow(
  graph: WorkflowGraph,
  stored: ReadonlyMap<string, NodePosition> = new Map(),
): WorkflowLayout {
  const placement = placeNodes(graph, stored)
  const byIndex = new Map(placement.boxes.map((b) => [b.index, b]))
  const routes = routeEdges(graph, placement, byIndex)
  const xs = placement.boxes.flatMap((b) => [b.x - b.width / 2, b.x + b.width / 2])
  const ys = placement.boxes.flatMap((b) => [b.y - b.height / 2, b.y + b.height / 2])
  for (const e of graph.edges) {
    const route = routes.get(e.index)
    if (!route) continue
    for (const p of route.points) {
      xs.push(p.x)
      ys.push(p.y)
    }
    const reach = labelReach(e.condition, e.order)
    if (reach !== null) {
      xs.push(route.label.x - reach, route.label.x + reach)
      ys.push(route.label.y - LABEL_HEIGHT / 2, route.label.y + LABEL_HEIGHT / 2)
    }
  }
  const bounds =
    xs.length === 0
      ? { minX: 0, minY: 0, maxX: 0, maxY: 0 }
      : { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) }
  return { boxes: placement.boxes, byIndex, routes, bounds }
}

/** The zoom at which `layout`'s bounds fill `viewport` with `padding` (a fraction of the bounds) on each side. */
export function fitZoom(layout: WorkflowLayout, viewport: Size, padding = 0.05): number {
  const width = layout.bounds.maxX - layout.bounds.minX
  const height = layout.bounds.maxY - layout.bounds.minY
  if (width <= 0 || height <= 0) return 1
  const scale = 1 + 2 * padding
  return Math.min(viewport.width / (width * scale), viewport.height / (height * scale))
}

/** The highest zoom a fit or the opening view uses. */
const FIT_MAX_ZOOM = 1
const OPENING_MARGIN = 40

/** The viewport that shows the whole layout, centred, at the fit zoom limited to the zoom range. Null for a container with no area. */
export function fitViewport(layout: WorkflowLayout, size: Size): { x: number; y: number; zoom: number } | null {
  if (size.width <= 0 || size.height <= 0) return null
  const { minX, minY, maxX, maxY } = layout.bounds
  const zoom = Math.min(Math.max(fitZoom(layout, size), CANVAS_MIN_ZOOM), FIT_MAX_ZOOM)
  return { x: (size.width - (minX + maxX) * zoom) / 2, y: (size.height - (minY + maxY) * zoom) / 2, zoom }
}

/**
 * Where the canvas opens in a container of `size`: the whole flow when that is readable, else `LOW_DETAIL_ZOOM` with
 * the START node (the first one, else the first node) at the left. Null for a container with no area.
 */
export function openingViewport(
  graph: WorkflowGraph,
  layout: WorkflowLayout,
  size: Size,
): { x: number; y: number; zoom: number } | null {
  if (size.width <= 0 || size.height <= 0) return null
  if (fitZoom(layout, size) >= LOW_DETAIL_ZOOM) return fitViewport(layout, size)
  const start = graph.nodes.find((n) => n.type === 'START') ?? graph.nodes[0]
  const box = start ? layout.byIndex.get(start.index) : undefined
  const zoom = LOW_DETAIL_ZOOM
  if (!box) return { x: size.width / 2, y: size.height / 2, zoom }
  return { x: OPENING_MARGIN - (box.x - box.width / 2) * zoom, y: size.height / 2 - box.y * zoom, zoom }
}
