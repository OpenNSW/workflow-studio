import { Graph, layout as dagreLayout, type EdgeLabel, type GraphLabel, type NodeLabel } from '@dagrejs/dagre'
import type { NodePosition } from '@/domain/editorMeta'
import type { WorkflowRegion } from '@/domain/workflowRegions'
import { conditionSummary } from '@/canvas/graph/format'
import {
  FAN,
  JOG,
  isClear,
  parallelLane,
  routeAround,
  searchRoute,
  simplify,
  straighten,
  type BendAt,
} from '@/canvas/graph/orthogonal'
import { PARALLEL_GAP, tidyCentres } from '@/canvas/graph/tidy'
import type { DanglingEdge, GraphEdge, GraphNode, NodeKind, WorkflowGraph } from '@/canvas/graph/workflowGraph'

/** The lowest zoom React Flow allows; the largest real workflow fits at about 0.05. */
export const CANVAS_MIN_ZOOM = 0.02

/** Below this zoom node and edge text is left out. */
export const LOW_DETAIL_ZOOM = 0.35

/** The lowest zoom at which the canvas opens or fits a workflow; below it node titles are hard to read. */
export const READABLE_ZOOM = 0.75

/**
 * The lowest zoom at which the overview a workflow opens as (its blocks collapsed to fit the canvas) is shown whole; its
 * boxes' titles stay legible there.
 */
export const OVERVIEW_ZOOM = 0.5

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

/**
 * `points` start at the source's right handle and end at the target's left. A run that holds a label may hold a
 * point in line with its neighbours where the label's stretch of it starts or ends, so the label sits at a segment's
 * midpoint.
 */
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

/** A part of a workflow that can be drawn as one box: its first node, its members and the group that holds it. */
export type CollapseGroup = Pick<WorkflowRegion, 'split' | 'members' | 'parent'>

/**
 * The groups of a workflow that can be drawn as one box and which of them are; both are keyed by the group's first node,
 * `split`, so no two groups that are collapsed together may share it.
 */
export interface Collapse {
  regions: readonly CollapseGroup[]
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
  /**
   * Edges drawn as one: for each drawn edge that stands for others between the same node and region box, every edge it
   * stands for, itself first, in file order.
   */
  merged: ReadonlyMap<number, readonly number[]>
  /** For each edge another one stands for, the drawn edge. */
  mergedInto: ReadonlyMap<number, number>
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
 * throws. Edge labels take part so conditions get room: each is as wide as its pill plus `FAN`, so the pill fits on the
 * run a branch takes after it turns next to its source.
 */
function runDagre(graph: WorkflowGraph): Map<number, Point> | null {
  try {
    const g = new Graph<GraphLabel, NodeLabel, EdgeLabel>({ multigraph: true })
    g.setGraph({ rankdir: 'LR', nodesep: 40, ranksep: 80, edgesep: 20, marginx: 40, marginy: 40 })
    g.setDefaultEdgeLabel(() => ({}))
    for (const n of graph.nodes) g.setNode(`n${n.index}`, { ...nodeSize(n.kind) })
    for (const e of graph.edges) {
      if (e.source === e.target) continue
      const reach = labelReach(e.condition, e.order)
      g.setEdge(
        `n${e.source}`,
        `n${e.target}`,
        reach === null ? {} : { width: reach * 2 + FAN, height: LABEL_HEIGHT },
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

/** The width of one character of an edge label's text, at the 11 px the canvas draws it in. */
export const LABEL_CHAR_WIDTH = 6.4
/** The room around an edge label's text inside its pill. */
export const LABEL_PADDING = 14
export const BADGE_RADIUS = 10
/** The space between an order badge and the pill it sits left of. */
export const BADGE_GAP = 4

/** What an edge's label draws: its condition's summary and pill width, and its badge's centre from the label point. */
export interface LabelShape {
  /** The condition's summary, or null with no condition. */
  text: string | null
  /** 0 with no condition. */
  pillWidth: number
  /** Null with no order. */
  badgeX: number | null
  /** Half the width of the whole label: the pill and the badge, centred on the label point. */
  reach: number
}

/**
 * The label an edge draws: the condition's summary in a pill centred on the label point, with the order badge left of
 * it (centred on the point when there is no pill). Null when the edge has neither. `reach` covers the badge on both
 * sides, so a label placed by it never overlaps what lies right of the pill either.
 */
export function labelShape(condition: string | null, order: number | null): LabelShape | null {
  if (condition === null && order === null) return null
  const text = condition === null ? null : conditionSummary(condition)
  const pillWidth = text === null ? 0 : Array.from(text).length * LABEL_CHAR_WIDTH + LABEL_PADDING
  const badgeX = order === null ? null : text === null ? 0 : -pillWidth / 2 - BADGE_RADIUS - BADGE_GAP
  const reach = Math.max(pillWidth / 2, badgeX === null ? 0 : Math.abs(badgeX) + BADGE_RADIUS)
  return { text, pillWidth, badgeX, reach }
}

/** Half the width of an edge's label; null when it has neither a condition nor an order. */
export function labelReach(condition: string | null, order: number | null): number | null {
  return labelShape(condition, order)?.reach ?? null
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
 * Moves each label to the best of its candidates: the midpoint of each vertical segment of its route, and of each
 * stretch of a horizontal segment between the places where other routes cross or join it. Candidates are judged in
 * order by the nodes the pill covers, the labels placed it covers, the route segments that cut through it (its own
 * segment counts when vertical, as a pill across it is struck through), whether another route runs along it, whether
 * it is vertical, how far back from the last segment it is, and how far along its segment. A label so sits on its own
 * horizontal run where one is clear, the last one first and near the run's start, and on a stub or a run shared with
 * sibling routes only when nothing else is. A label on a stretch splits its segment with points in line where the
 * stretch ends, so it still sits at a segment's midpoint. Later passes re-place each label that still covers a node or
 * a label against all the others, so two labels that chose against each other's first position settle. Returns the
 * edges whose label is cut by a route, or sits where another route runs along it.
 */
function placeLabels(graph: WorkflowGraph, routes: Map<number, EdgeRoute>, nodes: readonly NodeBox[]): Set<number> {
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
  // Every segment of every route, with its box, so a pill is tested against the few that are near it.
  const segments: { edge: number; k: number; a: Point; b: Point; box: Rect }[] = []
  for (const [edge, r] of routes) {
    for (let k = 0; k + 1 < r.points.length; k++) {
      const a = r.points[k]
      const b = r.points[k + 1]
      segments.push({
        edge,
        k,
        a,
        b,
        box: { minX: Math.min(a.x, b.x), maxX: Math.max(a.x, b.x), minY: Math.min(a.y, b.y), maxY: Math.max(a.y, b.y) },
      })
    }
  }
  const touches = (pill: Rect, box: Rect): boolean =>
    box.minX <= pill.maxX && pill.minX <= box.maxX && box.minY <= pill.maxY && pill.minY <= box.maxY
  /** Whether segment `seg` runs along the segment a→b where the pill lies. */
  const along = (seg: { a: Point; b: Point; box: Rect }, a: Point, b: Point, pill: Rect): boolean =>
    a.y === b.y
      ? seg.a.y === seg.b.y && seg.a.y === a.y && seg.box.minX < pill.maxX && pill.minX < seg.box.maxX
      : seg.a.x === seg.b.x && seg.a.x === a.x && seg.box.minY < pill.maxY && pill.minY < seg.box.maxY
  const clashes = (index: number): boolean => {
    const rect = placed.get(index)
    if (rect === undefined) return false
    if (nodeRects.some((n) => rectsOverlap(rect, n))) return true
    for (const [other, o] of placed) if (other !== index && rectsOverlap(rect, o)) return true
    return false
  }
  const better = (score: number[], than: number[] | null): boolean => {
    if (than === null) return true
    for (let i = 0; i < score.length; i++) if (score[i] !== than[i]) return score[i] < than[i]
    return false
  }
  /**
   * The stretches of horizontal segment k of `index`'s route between the places where another route crosses it or
   * joins it, each at least `JOG` long, from the segment's start onwards. A vertical segment is one stretch.
   */
  const stretches = (index: number, points: Point[], k: number): [number, number][] => {
    const a = points[k]
    const b = points[k + 1]
    if (a.y !== b.y) return [[a.x, b.x]]
    const lo = Math.min(a.x, b.x)
    const hi = Math.max(a.x, b.x)
    const cuts: number[] = []
    for (const seg of segments) {
      if (seg.edge === index || seg.box.maxX <= lo || seg.box.minX >= hi) continue
      if (seg.a.x === seg.b.x && seg.box.minY <= a.y && a.y <= seg.box.maxY) cuts.push(seg.a.x)
      else if (seg.a.y === seg.b.y && seg.a.y === a.y) cuts.push(seg.box.minX, seg.box.maxX)
    }
    const ends = [a.x]
    for (const x of [...new Set(cuts)].sort((p, q) => Math.abs(p - a.x) - Math.abs(q - a.x))) {
      if (x <= lo || x >= hi) continue
      if (Math.abs(x - ends[ends.length - 1]) >= JOG && Math.abs(b.x - x) >= JOG) ends.push(x)
    }
    ends.push(b.x)
    return ends.slice(1).map((x, i) => [ends[i], x])
  }
  const chosen = new Map<number, { k: number; from: number; to: number }>()
  const scores = new Map<number, number[]>()
  for (let pass = 0; pass < 3; pass++) {
    // After the first pass only the labels that still sit on a node or another label are placed again.
    const todo = pass === 0 ? [...reaches] : [...reaches].filter(([index]) => clashes(index))
    if (todo.length === 0) break
    for (const [index, reach] of todo) {
      const route = routes.get(index)
      if (route === undefined) continue
      let best: Point = route.label
      let bestScore: number[] | null = null
      for (let k = route.points.length - 2; k >= 0; k--) {
        const a = route.points[k]
        const b = route.points[k + 1]
        stretches(index, route.points, k).forEach(([from, to], order) => {
          const candidate = a.y === b.y ? { x: (from + to) / 2, y: a.y } : { x: a.x, y: (a.y + b.y) / 2 }
          const pill = rectAround(candidate, reach)
          const onNode = nodeRects.filter((n) => rectsOverlap(pill, n)).length
          let onLabel = 0
          for (const [other, rect] of placed) if (other !== index && rectsOverlap(pill, rect)) onLabel++
          let cut = 0
          let shared = 0
          for (const seg of segments) {
            if ((seg.edge === index && seg.k === k) || !touches(pill, seg.box)) continue
            if (seg.edge !== index && along(seg, a, b, pill)) shared = 1
            else if (segmentCrosses(seg.a, seg.b, pill)) cut++
          }
          const vertical = a.x === b.x ? 1 : 0
          const score = [onNode, onLabel, cut + vertical, shared, vertical, route.points.length - 2 - k, order]
          if (better(score, bestScore)) {
            best = candidate
            bestScore = score
            chosen.set(index, { k, from, to })
          }
        })
      }
      routes.set(index, { ...route, label: best })
      placed.set(index, rectAround(best, reach))
      if (bestScore !== null) scores.set(index, bestScore)
    }
  }
  // A label on part of a run splits the run there, so the label still sits at the midpoint of one of its segments.
  for (const [index, { k, from, to }] of chosen) {
    const route = routes.get(index)
    if (route === undefined) continue
    const a = route.points[k]
    const b = route.points[k + 1]
    if (a.y !== b.y) continue
    const inner = [from, to].filter((x) => x !== a.x && x !== b.x).map((x) => ({ x, y: a.y }))
    if (inner.length > 0) {
      routes.set(index, { ...route, points: [...route.points.slice(0, k + 1), ...inner, ...route.points.slice(k + 1)] })
    }
  }
  return new Set([...scores].filter(([, score]) => score[2] > 0 || score[3] > 0).map(([index]) => index))
}

/** Whether no segment of `routes` other than `index`'s crosses or runs along the horizontal run a→b. */
function runIsFree(routes: ReadonlyMap<number, Point[]>, index: number, a: Point, b: Point): boolean {
  const minX = Math.min(a.x, b.x)
  const maxX = Math.max(a.x, b.x)
  for (const [other, points] of routes) {
    if (other === index) continue
    for (let i = 0; i + 1 < points.length; i++) {
      const p = points[i]
      const q = points[i + 1]
      if (p.y === q.y && p.y === a.y && Math.max(p.x, q.x) > minX && Math.min(p.x, q.x) < maxX) return false
      if (p.x === q.x && p.x > minX && p.x < maxX && Math.min(p.y, q.y) < a.y && Math.max(p.y, q.y) > a.y) return false
    }
  }
  return true
}

/**
 * Gives labelled edges whose labels found no clear place (`placeLabels` returns them), and whose last run joins one
 * target's line along another route, a run of their own. An edge that can turn next to its target instead, with room
 * for its label on a clear run along its source's line after the fork, does that. The rest, grouped by target and the
 * side they join from, get lanes (see `parallelLane`). Taken in the order
 * they turn, each takes the nearest lane to the target's line, in steps of `PARALLEL_GAP`, beyond the lane of the one
 * before, so the lanes nest without crossing and all step onto the line next to the target. A lane must lie between
 * its source's height and the line and cross no box, and no other route may cross or run along its run. When that
 * fails, the edges that turn first keep their routes, one more at a time. Returns whether any route changed.
 */
function laneJoins(
  graph: WorkflowGraph,
  routes: Map<number, EdgeRoute>,
  edges: ReadonlySet<number>,
  boxes: NodeBox[],
): boolean {
  const current = new Map([...routes].map(([index, r]) => [index, simplify(r.points)]))
  const groups = new Map<string, number[]>()
  let changed = false
  for (const e of graph.edges) {
    const points = current.get(e.index)
    if (!edges.has(e.index) || points === undefined || routes.get(e.index)?.kind !== 'direct') continue
    const n = points.length
    if (n < 4 || runIsFree(current, e.index, points[n - 2], points[n - 1])) continue
    // Turning next to the target leaves the label the run along the source's line, which costs no extra bends.
    const late = routeAround(points[0], points[n - 1], boxes, 'target')
    const room = 2 * (labelReach(e.condition, e.order) ?? 0) + 2 * JOG
    const lead = { x: late[0].x + FAN, y: late[0].y }
    if (late.length === 4 && late[1].x - lead.x >= room && runIsFree(current, e.index, lead, late[1])) {
      current.set(e.index, late)
      const route = routes.get(e.index) as EdgeRoute
      routes.set(e.index, { ...route, points: late, label: labelPoint(late) })
      changed = true
      continue
    }
    const side = Math.sign(points[n - 3].y - points[n - 1].y)
    if (side !== 0) groups.set(`${e.target}:${side}`, [...(groups.get(`${e.target}:${side}`) ?? []), e.index])
  }
  const turn = (index: number): number => {
    const points = current.get(index) as Point[]
    return points[points.length - 2].x
  }
  for (const group of groups.values()) {
    const sorted = [...group].sort((a, b) => turn(a) - turn(b) || a - b)
    // The edges that turn first stay on the line when the later ones can't all have lanes beside them.
    for (let first = 0; first < sorted.length; first++) {
      const lanes = new Map<number, Point[]>()
      let level = 0
      for (const index of sorted.slice(first)) {
        const points = current.get(index) as Point[]
        const n = points.length
        const line = points[n - 1].y
        const side = Math.sign(points[n - 3].y - line)
        for (let k = level + 1; k * PARALLEL_GAP + JOG <= Math.abs(points[n - 3].y - line); k++) {
          const lane = parallelLane(points, side * k * PARALLEL_GAP, boxes)
          if (lane === null) continue
          lanes.set(index, lane)
          level = k
          break
        }
        if (!lanes.has(index)) break
      }
      if (lanes.size !== sorted.length - first) continue
      const after = new Map([...current].map(([index, points]) => [index, lanes.get(index) ?? points]))
      const free = [...lanes].every(([index, lane]) =>
        runIsFree(after, index, lane[lane.length - 4], lane[lane.length - 3]),
      )
      if (!free) continue
      for (const [index, lane] of lanes) {
        current.set(index, lane)
        const route = routes.get(index) as EdgeRoute
        routes.set(index, { ...route, points: lane, label: labelPoint(lane) })
      }
      changed = true
      break
    }
  }
  return changed
}

/**
 * Where each left-to-right edge turns: next to a source with several such edges out, so its branches fork at one
 * corner; else next to a target with several in, so they join just before it; else next to the source for an edge
 * with a label, so the label has the long run after the turn.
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
    const labelled = e.condition !== null || e.order !== null
    out.set(
      e.index,
      (outs.get(e.source) ?? 0) > 1
        ? 'source'
        : (ins.get(e.target) ?? 0) > 1
          ? 'target'
          : labelled
            ? 'source'
            : 'middle',
    )
  }
  return out
}

function routeEdges(graph: WorkflowGraph, placement: Placement, byIndex: Map<number, NodeBox>): Map<number, EdgeRoute> {
  const routes = new Map<number, EdgeRoute>()
  const loops: Span[] = []
  const bends = bendPlaces(graph, byIndex)
  const twins = new Map<string, number>()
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

    const base = routeAround(sR, tL, placement.boxes, bends.get(e.index))
    // A second or later edge between the same two nodes takes a lane of its own, below then above the first.
    const twin = twins.get(`${e.source}>${e.target}`) ?? 0
    twins.set(`${e.source}>${e.target}`, twin + 1)
    const offset = Math.ceil(twin / 2) * PARALLEL_GAP * (twin % 2 === 1 ? 1 : -1)
    const points =
      twin === 0
        ? base
        : (parallelLane(base, offset, placement.boxes) ?? parallelLane(base, -offset, placement.boxes) ?? base)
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
  merged: ReadonlyMap<number, readonly number[]>
  mergedInto: ReadonlyMap<number, number>
}

/** The label of an edge that stands for `count` edges. */
export const mergedLabel = (count: number): string => `${count} edges`

/** The outermost collapsed regions: those no other collapsed region holds. */
function outermostCollapsed(collapse: Collapse): CollapseGroup[] {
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
 * an end inside a region is drawn to or from its box; an edge with both ends in one region is left out. Edges with the
 * same drawn ends, one of them a box, are drawn as the first of them, labelled with how many there are.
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
  const byEnds = new Map<string, number>()
  const merged = new Map<number, number[]>()
  const mergedInto = new Map<number, number>()
  for (const e of graph.edges) {
    const source = end(e.source)
    const target = end(e.target)
    if (source === target) continue
    const ends = `${source} ${target}`
    const first = byEnds.get(ends)
    if (first !== undefined && (source < 0 || target < 0)) {
      merged.set(first, [...(merged.get(first) ?? [first]), e.index])
      mergedInto.set(e.index, first)
      continue
    }
    byEnds.set(ends, e.index)
    edges.push({ ...e, source, target })
  }
  for (let k = 0; k < edges.length; k++) {
    const all = merged.get(edges[k].index)
    if (all !== undefined) edges[k] = { ...edges[k], condition: mergedLabel(all.length), order: null }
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
    merged,
    mergedInto,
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
  const unclear = placeLabels(drawn, routes, obstacles)
  if (laneJoins(drawn, routes, unclear, obstacles)) {
    for (const [index, route] of routes) {
      const points = simplify(route.points)
      routes.set(index, { ...route, points, label: labelPoint(points) })
    }
    placeLabels(drawn, routes, obstacles)
  }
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
    merged: display?.merged ?? new Map(),
    mergedInto: display?.mergedInto ?? new Map(),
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
 * Where the canvas opens an overview in a container of `size`: the whole layout, centred, at the fit zoom clamped to
 * `OVERVIEW_ZOOM`…1; a layout too wide for that starts at the left edge, so the flow's start shows. Null for a container
 * with no area.
 */
export function overviewViewport(layout: WorkflowLayout, size: Size): { x: number; y: number; zoom: number } | null {
  if (size.width <= 0 || size.height <= 0) return null
  const { minX, minY, maxX, maxY } = layout.bounds
  const zoom = Math.min(Math.max(fitZoom(layout, size), OVERVIEW_ZOOM), FIT_MAX_ZOOM)
  const centred = (size.width - (minX + maxX) * zoom) / 2
  const x = (maxX - minX) * zoom > size.width ? OPENING_MARGIN - minX * zoom : centred
  return { x, y: (size.height - (minY + maxY) * zoom) / 2, zoom }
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
