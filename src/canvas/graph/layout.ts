import { Graph, layout as dagreLayout, type EdgeLabel, type GraphLabel, type NodeLabel } from '@dagrejs/dagre'
import type { NodePosition } from '@/domain/editorMeta'
import type { WorkflowRegion } from '@/domain/workflowRegions'
import { CONDITION_DISPLAY_MAX } from '@/canvas/graph/format'
import { isClear, routeAround, searchRoute, simplify, straighten, type BendAt } from '@/canvas/graph/orthogonal'
import { tidyCentres } from '@/canvas/graph/tidy'
import type { DanglingEdge, GraphEdge, GraphNode, NodeKind, WorkflowGraph } from '@/canvas/graph/workflowGraph'

/** The lowest zoom React Flow allows; the largest real workflow fits at about 0.05. */
export const CANVAS_MIN_ZOOM = 0.02

/** Below this zoom node and edge text is left out. */
export const LOW_DETAIL_ZOOM = 0.35

/** The lowest zoom at which the canvas opens or fits a workflow; below it node titles are hard to read. */
export const READABLE_ZOOM = 0.75

/** The factor one press of a zoom control applies. */
export const ZOOM_STEP = 1.5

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

/** A collapsed region drawn as one box. `split` is the file index of the region's split node; `x` and `y` are the centre. */
export interface RegionBox {
  split: number
  x: number
  y: number
  width: 240
  height: 72
}

/** The regions of a workflow and which of them are drawn as one box; entries are split node indices. */
export interface Collapse {
  regions: readonly WorkflowRegion[]
  collapsed: ReadonlySet<number>
}

/** The stand-in for the node a dangling edge names, which doesn't exist. `x` and `y` are the centre. */
export interface GhostBox {
  edgeIndex: number
  missingId: string
  x: number
  y: number
  width: 160
  height: 40
}

export interface WorkflowLayout {
  /** The drawn nodes; none that a collapsed region hides. */
  boxes: NodeBox[]
  /** The stand-ins for missing nodes: obstacles for the router and part of `bounds`, but not nodes. */
  ghosts: GhostBox[]
  byIndex: ReadonlyMap<number, NodeBox>
  /** By edge index; a dangling edge's route runs between its anchor node and its ghost. */
  routes: ReadonlyMap<number, EdgeRoute>
  /** Everything drawn: the boxes, the region boxes, the routes and the edge labels. */
  bounds: { minX: number; minY: number; maxX: number; maxY: number }
  /** One box for each outermost collapsed region. */
  regionBoxes: RegionBox[]
  /** File indices of the nodes inside a collapsed region. */
  hidden: ReadonlySet<number>
  /** For each hidden node, the split of the outermost collapsed region that holds it. */
  regionOf: ReadonlyMap<number, number>
  /** True when a collapsed region changed the layout: stored centres are ignored. */
  collapsedView: boolean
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

/**
 * Dagre's node centres by node index, tidied for straight orthogonal edges (see `tidyCentres`), or null when dagre
 * throws. Edge labels take part so conditions get room.
 */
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
    const boxes = graph.nodes.map((n) => ({ index: n.index, ...(centres.get(n.index) as Point), ...nodeSize(n.kind) }))
    return tidyCentres(boxes, graph.edges)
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

interface Rect {
  minX: number
  maxX: number
  minY: number
  maxY: number
}

const rectAround = (p: Point, reach: number): Rect => ({
  minX: p.x - reach,
  maxX: p.x + reach,
  minY: p.y - LABEL_HEIGHT / 2,
  maxY: p.y + LABEL_HEIGHT / 2,
})

/** Whether the interiors of two rectangles overlap; touching edges don't count. */
const rectsOverlap = (a: Rect, b: Rect): boolean =>
  a.minX < b.maxX && b.minX < a.maxX && a.minY < b.maxY && b.minY < a.maxY

/** Whether an axis-aligned segment of a route passes through the interior of `r`. */
function segmentCrosses(a: Point, b: Point, r: Rect): boolean {
  return (
    Math.max(Math.min(a.x, b.x), r.minX) < Math.min(Math.max(a.x, b.x), r.maxX) + (a.x === b.x ? 0.001 : 0) &&
    Math.max(Math.min(a.y, b.y), r.minY) < Math.min(Math.max(a.y, b.y), r.maxY) + (a.y === b.y ? 0.001 : 0)
  )
}

/**
 * Moves each label to the first of its route's candidate points where its pill clears every node, the labels placed
 * and the other routes: the last segment's midpoint, then the earlier segments' midpoints, then `labelPoint`. A label
 * with no clear candidate takes the one that overlaps least, nodes first. Later passes re-place each label against all the
 * others, so two labels that chose against each other's first position settle.
 */
function placeLabels(graph: WorkflowGraph, routes: Map<number, EdgeRoute>, nodes: readonly NodeBox[]): void {
  const reaches = new Map<number, number>()
  for (const e of graph.edges) {
    const reach = labelReach(e.condition, e.order)
    if (reach !== null && routes.has(e.index)) reaches.set(e.index, reach)
  }
  const nodeRects: Rect[] = nodes.map((b) => ({
    minX: b.x - b.width / 2,
    maxX: b.x + b.width / 2,
    minY: b.y - b.height / 2,
    maxY: b.y + b.height / 2,
  }))
  const placed = new Map<number, Rect>()
  const candidatesOf = (route: EdgeRoute): Point[] => {
    const mids: Point[] = []
    for (let i = route.points.length - 2; i >= 0; i--) {
      mids.push({
        x: (route.points[i].x + route.points[i + 1].x) / 2,
        y: (route.points[i].y + route.points[i + 1].y) / 2,
      })
    }
    return [...mids, labelPoint(route.points)]
  }
  // Every segment of every route, with its box, so a pill is tested against the few that are near it.
  const segments: { edge: number; a: Point; b: Point; box: Rect }[] = []
  for (const [edge, r] of routes) {
    for (let k = 0; k + 1 < r.points.length; k++) {
      const a = r.points[k]
      const b = r.points[k + 1]
      segments.push({
        edge,
        a,
        b,
        box: { minX: Math.min(a.x, b.x), maxX: Math.max(a.x, b.x), minY: Math.min(a.y, b.y), maxY: Math.max(a.y, b.y) },
      })
    }
  }
  const touches = (pill: Rect, box: Rect): boolean =>
    box.minX <= pill.maxX && pill.minX <= box.maxX && box.minY <= pill.maxY && pill.minY <= box.maxY
  const clashes = (index: number): boolean => {
    const rect = placed.get(index)
    if (rect === undefined) return false
    if (nodeRects.some((n) => rectsOverlap(rect, n))) return true
    for (const [other, o] of placed) if (other !== index && rectsOverlap(rect, o)) return true
    return false
  }
  for (let pass = 0; pass < 3; pass++) {
    // After the first pass only the labels that still sit on a node or another label are placed again.
    const todo = pass === 0 ? [...reaches] : [...reaches].filter(([index]) => clashes(index))
    if (todo.length === 0) break
    for (const [index, reach] of todo) {
      const route = routes.get(index)
      if (route === undefined) continue
      let best: Point = route.label
      let bestScore: [number, number, number] | null = null
      for (const candidate of candidatesOf(route)) {
        const pill = rectAround(candidate, reach)
        const onNode = nodeRects.filter((n) => rectsOverlap(pill, n)).length
        let onLabel = 0
        for (const [other, rect] of placed) if (other !== index && rectsOverlap(pill, rect)) onLabel++
        let onRoute = 0
        for (const seg of segments) {
          if (seg.edge !== index && touches(pill, seg.box) && segmentCrosses(seg.a, seg.b, pill)) onRoute++
        }
        const score: [number, number, number] = [onNode, onLabel, onRoute]
        const better =
          bestScore === null ||
          score[0] < bestScore[0] ||
          (score[0] === bestScore[0] &&
            (score[1] < bestScore[1] || (score[1] === bestScore[1] && score[2] < bestScore[2])))
        if (better) {
          best = candidate
          bestScore = score
        }
      }
      routes.set(index, { ...route, label: best })
      placed.set(index, rectAround(best, reach))
    }
  }
}

/**
 * Where each left-to-right edge turns: next to a source with several such edges out, so its branches fork at one
 * corner; else next to a target with several in, so they join just before it.
 */
function bendPlaces(graph: WorkflowGraph, byIndex: Map<number, NodeBox>): Map<number, BendAt> {
  const outs = new Map<number, number>()
  const ins = new Map<number, number>()
  const forward = graph.edges.filter((e) => {
    const s = byIndex.get(e.source)
    const t = byIndex.get(e.target)
    return s !== undefined && t !== undefined && t.x > s.x
  })
  for (const e of forward) {
    outs.set(e.source, (outs.get(e.source) ?? 0) + 1)
    ins.set(e.target, (ins.get(e.target) ?? 0) + 1)
  }
  const out = new Map<number, BendAt>()
  for (const e of forward) {
    out.set(e.index, (outs.get(e.source) ?? 0) > 1 ? 'source' : (ins.get(e.target) ?? 0) > 1 ? 'target' : 'middle')
  }
  return out
}

function routeEdges(graph: WorkflowGraph, placement: Placement, byIndex: Map<number, NodeBox>): Map<number, EdgeRoute> {
  const routes = new Map<number, EdgeRoute>()
  const loops: Span[] = []
  const bends = bendPlaces(graph, byIndex)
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
        const stubbed = viaStubs === null ? null : straighten(simplify([sR, ...viaStubs, tL]), placement.boxes)
        const detour =
          stubbed !== null && isClear(stubbed, placement.boxes)
            ? stubbed
            : [searchRoute(sR, tL, placement.boxes)]
                .map((c) => (c === null ? null : straighten(c, placement.boxes)))
                .find((c) => c !== null && isClear(c, placement.boxes))
        if (detour) {
          points = detour
          label = labelPoint(detour)
        }
      }
      routes.set(e.index, { kind: 'back', points, label })
      continue
    }

    const points = routeAround(sR, tL, placement.boxes, bends.get(e.index))
    routes.set(e.index, { kind: 'direct', points, label: labelPoint(points) })
  }
  return routes
}

const REGION_SIZE = { width: 240, height: 72 } as const
const GHOST_SIZE = { width: 160, height: 40 } as const
const GHOST_GAP = 80

/** A ghost as a box the router and the overlap pass treat as an obstacle. */
function ghostObstacle(ghost: GhostBox): NodeBox {
  return { index: -1_000_000 - ghost.edgeIndex, id: `g${ghost.edgeIndex}`, ...ghost, placed: 'auto' }
}

/**
 * A ghost for each dangling edge whose anchor is drawn: `GHOST_GAP` beside the anchor (right of a source, left of a
 * target), moved down while it overlaps a node or an earlier ghost.
 */
function placeGhosts(
  dangling: readonly DanglingEdge[],
  byIndex: ReadonlyMap<number, NodeBox>,
  boxes: NodeBox[],
): GhostBox[] {
  const ghosts: GhostBox[] = []
  for (const edge of dangling) {
    const anchor = byIndex.get(edge.anchor)
    if (anchor === undefined) continue
    const side = edge.anchorEnd === 'source' ? 1 : -1
    const ghost: GhostBox = {
      edgeIndex: edge.index,
      missingId: edge.missingId,
      x: anchor.x + side * (anchor.width / 2 + GHOST_GAP + GHOST_SIZE.width / 2),
      y: anchor.y,
      ...GHOST_SIZE,
    }
    const taken = (): NodeBox[] => [...boxes, ...ghosts.map(ghostObstacle)]
    while (taken().some((other) => overlapping(ghostObstacle(ghost), other, OVERLAP_MARGIN))) {
      ghost.y += ghost.height + SHIFT_GAP
    }
    ghosts.push(ghost)
  }
  return ghosts
}

/** The route of a dangling edge, from its source's right handle to its target's left, around every obstacle. */
function routeDangling(edge: DanglingEdge, anchor: NodeBox, ghost: GhostBox, obstacles: NodeBox[]): EdgeRoute {
  const from: Point =
    edge.anchorEnd === 'source'
      ? { x: anchor.x + anchor.width / 2, y: anchor.y }
      : { x: ghost.x + ghost.width / 2, y: ghost.y }
  const to: Point =
    edge.anchorEnd === 'source'
      ? { x: ghost.x - ghost.width / 2, y: ghost.y }
      : { x: anchor.x - anchor.width / 2, y: anchor.y }
  const points = routeAround(from, to, obstacles)
  return { kind: 'direct', points, label: labelPoint(points) }
}

/** A region's box takes the index `-(split + 1)` among the display nodes. */
const regionKey = (split: number): number => -(split + 1)

interface DisplayGraph {
  graph: WorkflowGraph
  regionBoxIndices: ReadonlyMap<number, number>
  hidden: ReadonlySet<number>
  regionOf: ReadonlyMap<number, number>
}

/** The outermost collapsed regions: those no other collapsed region holds. */
function outermostCollapsed(collapse: Collapse): WorkflowRegion[] {
  const effective = collapse.regions.filter((r) => collapse.collapsed.has(r.split))
  const splits = new Set(effective.map((r) => r.split))
  const bySplit = new Map(collapse.regions.map((r) => [r.split, r]))
  return effective.filter((r) => {
    for (let at = r.parent; at !== null; at = bySplit.get(at)?.parent ?? null) {
      if (splits.has(at)) return false
    }
    return true
  })
}

/**
 * The graph a collapsed view draws: the visible nodes and one pseudo node per outermost collapsed region. An edge with
 * an end inside a region is drawn to or from its box; an edge with both ends in one region is left out.
 */
function displayGraph(graph: WorkflowGraph, collapse: Collapse): DisplayGraph | null {
  const outer = outermostCollapsed(collapse)
  if (outer.length === 0) return null
  const boxOf = new Map<number, number>()
  const hidden = new Set<number>()
  for (const region of outer) {
    for (const member of region.members) {
      hidden.add(member)
      boxOf.set(member, region.split)
    }
  }
  const nodes: GraphNode[] = graph.nodes.filter((n) => !hidden.has(n.index))
  for (const region of outer) {
    const id = `r${region.split}`
    nodes.push({
      index: regionKey(region.split),
      id,
      type: 'REGION',
      kind: 'TASK',
      label: id,
      gatewayType: null,
      taskTemplateId: null,
      node: { id, type: 'REGION' },
    })
  }
  const end = (index: number): number => (boxOf.has(index) ? regionKey(boxOf.get(index) as number) : index)
  const edges: GraphEdge[] = []
  for (const e of graph.edges) {
    const source = end(e.source)
    const target = end(e.target)
    if (source === target) continue
    edges.push({ ...e, source, target })
  }
  const byIndex = new Map(nodes.map((n) => [n.index, n]))
  const display: WorkflowGraph = {
    nodes,
    edges,
    cantDraw: graph.cantDraw,
    nodeAt: (i) => byIndex.get(i),
    edgeAt: (i) => edges.find((e) => e.index === i),
    danglingEdges: graph.danglingEdges,
    danglingAt: (i) => graph.danglingAt(i),
  }
  return {
    graph: display,
    regionBoxIndices: new Map(outer.map((r) => [r.split, regionKey(r.split)])),
    hidden,
    regionOf: boxOf,
  }
}

/**
 * Places every drawn node and routes every drawn edge. Stored centres are taken as they are; the rest come from a
 * left-to-right layered layout, nudged down until they overlap no placed node. With a collapsed region the drawn graph
 * has one box for each outermost collapsed region in place of its nodes, is laid out by dagre alone, and ignores
 * stored centres.
 */
export function layoutWorkflow(
  graph: WorkflowGraph,
  stored: ReadonlyMap<string, NodePosition> = new Map(),
  collapse?: Collapse,
): WorkflowLayout {
  const display = collapse === undefined ? null : displayGraph(graph, collapse)
  const drawn = display === null ? graph : display.graph
  const placement = placeNodes(drawn, display === null ? stored : new Map())
  const byIndex = new Map(placement.boxes.map((b) => [b.index, b]))
  const ghosts = placeGhosts(drawn.danglingEdges, byIndex, placement.boxes)
  const obstacles = [...placement.boxes, ...ghosts.map(ghostObstacle)]
  const routes = routeEdges(drawn, { boxes: obstacles }, byIndex)
  placeLabels(drawn, routes, obstacles)
  for (const ghost of ghosts) {
    const edge = drawn.danglingAt(ghost.edgeIndex)
    const anchor = edge === undefined ? undefined : byIndex.get(edge.anchor)
    if (edge !== undefined && anchor !== undefined)
      routes.set(edge.index, routeDangling(edge, anchor, ghost, obstacles))
  }
  const xs = obstacles.flatMap((b) => [b.x - b.width / 2, b.x + b.width / 2])
  const ys = obstacles.flatMap((b) => [b.y - b.height / 2, b.y + b.height / 2])
  for (const e of [...drawn.edges, ...drawn.danglingEdges.map((d) => ({ ...d, condition: null, order: null }))]) {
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
  const boxes = placement.boxes.filter((b) => b.index >= 0)
  const regionBoxes: RegionBox[] = []
  for (const [split, key] of display?.regionBoxIndices ?? []) {
    const box = byIndex.get(key)
    if (box) regionBoxes.push({ split, x: box.x, y: box.y, ...REGION_SIZE })
  }
  return {
    boxes,
    ghosts,
    byIndex: new Map(boxes.map((b) => [b.index, b])),
    routes,
    bounds,
    regionBoxes,
    hidden: display?.hidden ?? new Set(),
    regionOf: display?.regionOf ?? new Map(),
    collapsedView: display !== null,
  }
}

/** The layout of `graph`, or an automatic layout without the stored centres and a message when `layoutWorkflow` throws. */
export function layoutOrFallback(
  graph: WorkflowGraph,
  stored: ReadonlyMap<string, NodePosition>,
  collapse?: Collapse,
): { layout: WorkflowLayout; failure: string | null } {
  try {
    return { layout: layoutWorkflow(graph, stored, collapse), failure: null }
  } catch (cause) {
    const failure = cause instanceof Error ? cause.message : String(cause)
    return { layout: layoutWorkflow(graph, new Map(), collapse), failure }
  }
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
 * Where the canvas opens in a container of `size`: the whole flow when that is readable, else `READABLE_ZOOM` with
 * the START node (the first one, else the first node) at the left, centred vertically. Null for a container with no area.
 */
export function openingViewport(
  graph: WorkflowGraph,
  layout: WorkflowLayout,
  size: Size,
): { x: number; y: number; zoom: number } | null {
  if (size.width <= 0 || size.height <= 0) return null
  if (fitZoom(layout, size) >= READABLE_ZOOM) return fitViewport(layout, size)
  return startViewport(graph, layout, size, READABLE_ZOOM, 'start')
}

/** `zoom` with START `OPENING_MARGIN` from the left, and the START node's or the layout's vertical middle in the middle. */
function startViewport(
  graph: WorkflowGraph,
  layout: WorkflowLayout,
  size: Size,
  zoom: number,
  vertical: 'start' | 'bounds',
): { x: number; y: number; zoom: number } {
  const start =
    graph.nodes.find((n) => n.type === 'START' && !layout.hidden.has(n.index)) ??
    graph.nodes.find((n) => !layout.hidden.has(n.index))
  const box = start ? layout.byIndex.get(start.index) : undefined
  if (!box) return { x: size.width / 2, y: size.height / 2, zoom }
  const middle = vertical === 'start' ? box.y : (layout.bounds.minY + layout.bounds.maxY) / 2
  return { x: OPENING_MARGIN - (box.x - box.width / 2) * zoom, y: size.height / 2 - middle * zoom, zoom }
}

/**
 * The viewport the Fit control gives: the whole flow when it is readable, else a zoom that fits the height clamped to
 * `READABLE_ZOOM`…1, with START at the left (the layout's vertical middle in the middle when its height fits). Null for
 * a container with no area.
 */
export function readableFitViewport(
  graph: WorkflowGraph,
  layout: WorkflowLayout,
  size: Size,
): { x: number; y: number; zoom: number } | null {
  if (size.width <= 0 || size.height <= 0) return null
  if (fitZoom(layout, size) >= READABLE_ZOOM) return fitViewport(layout, size)
  const height = layout.bounds.maxY - layout.bounds.minY
  const heightZoom = height > 0 ? size.height / (height * 1.1) : 1
  const zoom = Math.min(Math.max(heightZoom, READABLE_ZOOM), FIT_MAX_ZOOM)
  return startViewport(graph, layout, size, zoom, height * zoom <= size.height ? 'bounds' : 'start')
}
