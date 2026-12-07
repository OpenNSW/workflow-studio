import type { NodeBox, Point } from '@/canvas/graph/layout'

/** How far a route keeps from the boxes it passes. */
const MARGIN = 12
/** What a bend costs the search, in pixels of length: a route takes a detour this long to save one. */
const BEND_COST = 24
/** The shortest first segment a route leaves its source by, so the first corner stays clear of the node. */
export const LEAD = 16
/** The shortest last segment a route arrives by: the arrowhead and a rounded corner fit on it. */
export const ARRIVAL = 24
/** How far from its source a fanning route turns, and from its target a joining route turns. */
export const FAN = 40
/** How far a searched route keeps from boxes where it can: half a label's height, so a label on it clears them. */
const KEEP = 11
/** Segments shorter than this inside a route are jogs that `straighten` takes out. */
export const JOG = 12
/** The first search window: boxes farther than this from the two ends are ignored until the search fails. */
const WINDOW = 240

interface Rect {
  left: number
  right: number
  top: number
  bottom: number
}

function rectOf(b: NodeBox): Rect {
  return { left: b.x - b.width / 2, right: b.x + b.width / 2, top: b.y - b.height / 2, bottom: b.y + b.height / 2 }
}

/** Whether the axis-aligned segment p→q passes through the interior of the rectangle, shrunk by 1 px. */
function crosses(p: Point, q: Point, r: Rect): boolean {
  const x0 = Math.min(p.x, q.x)
  const x1 = Math.max(p.x, q.x)
  const y0 = Math.min(p.y, q.y)
  const y1 = Math.max(p.y, q.y)
  return x1 > r.left + 1 && x0 < r.right - 1 && y1 > r.top + 1 && y0 < r.bottom - 1
}

function clear(points: Point[], obstacles: Rect[]): boolean {
  for (let i = 0; i + 1 < points.length; i++) {
    if (obstacles.some((r) => crosses(points[i], points[i + 1], r))) return false
  }
  return true
}

/**
 * The points with repeated ones and the middle point of any straight run removed. A route always keeps its two ends,
 * so one whose ends coincide stays two points.
 */
export function simplify(points: Point[]): Point[] {
  const out: Point[] = []
  for (const p of points) {
    const last = out[out.length - 1]
    if (last && last.x === p.x && last.y === p.y) continue
    const before = out[out.length - 2]
    if (last && before && ((before.x === last.x && last.x === p.x) || (before.y === last.y && last.y === p.y))) {
      out[out.length - 1] = p
      continue
    }
    out.push(p)
  }
  if (out.length < 2 && points.length > 0) return [points[0], points[points.length - 1]]
  return out
}

/** A binary min-heap keyed by priority. */
class Heap<T> {
  private items: { priority: number; value: T }[] = []

  get size(): number {
    return this.items.length
  }

  push(priority: number, value: T): void {
    const items = this.items
    items.push({ priority, value })
    let i = items.length - 1
    while (i > 0) {
      const parent = (i - 1) >> 1
      if (items[parent].priority <= items[i].priority) break
      ;[items[parent], items[i]] = [items[i], items[parent]]
      i = parent
    }
  }

  pop(): T | undefined {
    const items = this.items
    const top = items[0]
    const last = items.pop()
    if (top === undefined || last === undefined) return undefined
    if (items.length > 0) {
      items[0] = last
      let i = 0
      for (;;) {
        const l = i * 2 + 1
        const r = l + 1
        let m = i
        if (l < items.length && items[l].priority < items[m].priority) m = l
        if (r < items.length && items[r].priority < items[m].priority) m = r
        if (m === i) break
        ;[items[m], items[i]] = [items[i], items[m]]
        i = m
      }
    }
    return top.value
  }
}

const unique = (values: number[]): number[] => [...new Set(values)].sort((a, b) => a - b)

/**
 * The cheapest axis-aligned path over the grid of box edges that keeps `keep` away from every box (touching at `keep`
 * 0); null when the grid holds none.
 */
function search(from: Point, to: Point, obstacles: Rect[], endEast: boolean, keep: number): Point[] | null {
  const blocks = obstacles.map((r) => ({
    left: r.left - keep,
    right: r.right + keep,
    top: r.top - keep,
    bottom: r.bottom + keep,
  }))
  const xs = unique([from.x, to.x, ...obstacles.flatMap((r) => [r.left - MARGIN, r.right + MARGIN])])
  const ys = unique([from.y, to.y, ...obstacles.flatMap((r) => [r.top - MARGIN, r.bottom + MARGIN])])
  const xi = new Map(xs.map((x, i) => [x, i]))
  const yi = new Map(ys.map((y, i) => [y, i]))
  const start = { x: xi.get(from.x) ?? 0, y: yi.get(from.y) ?? 0 }
  const goal = { x: xi.get(to.x) ?? 0, y: yi.get(to.y) ?? 0 }
  const DIRS = [
    { dx: 1, dy: 0 },
    { dx: -1, dy: 0 },
    { dx: 0, dy: 1 },
    { dx: 0, dy: -1 },
  ]
  const key = (x: number, y: number, d: number): number => (y * xs.length + x) * 4 + d
  const cost = new Map<number, number>()
  const previous = new Map<number, number>()
  const heap = new Heap<{ x: number; y: number; d: number; g: number }>()
  const heuristic = (x: number, y: number): number => Math.abs(xs[x] - to.x) + Math.abs(ys[y] - to.y)
  cost.set(key(start.x, start.y, 0), 0)
  heap.push(heuristic(start.x, start.y), { ...start, d: 0, g: 0 })
  while (heap.size > 0) {
    const cur = heap.pop()
    if (cur === undefined) break
    const here = key(cur.x, cur.y, cur.d)
    if (cur.g > (cost.get(here) ?? Infinity)) continue
    if (cur.x === goal.x && cur.y === goal.y && (!endEast || cur.d === 0)) {
      const path: Point[] = []
      for (let k: number | undefined = here; k !== undefined; k = previous.get(k)) {
        const d = k % 4
        const cell = (k - d) / 4
        path.push({ x: xs[cell % xs.length], y: ys[Math.floor(cell / xs.length)] })
      }
      return simplify(path.reverse())
    }
    DIRS.forEach(({ dx, dy }, d) => {
      const nx = cur.x + dx
      const ny = cur.y + dy
      if (nx < 0 || ny < 0 || nx >= xs.length || ny >= ys.length) return
      const a = { x: xs[cur.x], y: ys[cur.y] }
      const b = { x: xs[nx], y: ys[ny] }
      if (blocks.some((r) => crosses(a, b, r))) return
      const g = cur.g + Math.abs(b.x - a.x) + Math.abs(b.y - a.y) + (d === cur.d ? 0 : BEND_COST)
      const next = key(nx, ny, d)
      if (g >= (cost.get(next) ?? Infinity)) return
      cost.set(next, g)
      previous.set(next, here)
      heap.push(g + heuristic(nx, ny), { x: nx, y: ny, d, g })
    })
  }
  return null
}

/** Whether no segment of `points` passes through the interior of any of `boxes`. */
export function isClear(points: Point[], boxes: NodeBox[]): boolean {
  return clear(points, boxes.map(rectOf))
}

/**
 * The cheapest axis-aligned route from `from` to `to` that avoids every box, and keeps `keep` away from each, found on
 * the grid of box edges. The search window widens until a route clear of every box turns up; the last window holds
 * them all. Null when none exists. The route arrives heading east unless `endEast` is false.
 */
export function searchRoute(from: Point, to: Point, boxes: NodeBox[], endEast = true, keep = 0): Point[] | null {
  const obstacles = boxes.map(rectOf)
  for (let reach = WINDOW; ; reach *= 4) {
    const everything = reach >= extent(obstacles, from, to)
    const near = everything ? obstacles : obstacles.filter((r) => inWindow(r, from, to, reach))
    const found = search(from, to, near, endEast, keep)
    if (found !== null && clear(found, obstacles)) return found
    if (everything) return null
  }
}

/**
 * Where a route with one vertical segment turns: next to its source when the source fans out to several targets, next
 * to its target when several routes join there, else halfway.
 */
export type BendAt = 'source' | 'target' | 'middle'

/**
 * An orthogonal route from `from` (a source's right handle) to `to` (a target's left handle) that crosses none of
 * `boxes`, the two end boxes included. It leaves by at least `LEAD` and arrives by at least `ARRIVAL` where the gap
 * allows. It is straight when the two handles share a height and nothing is in the way; else it prefers one vertical
 * segment, as near the place `bendAt` names as a clear one goes; else it searches for the route with the fewest bends
 * between the two ends' stubs, then between the handles themselves, and takes out the jogs (see `straighten`). Falls back
 * to the halfway route only when no clear route exists.
 */
export function routeAround(from: Point, to: Point, boxes: NodeBox[], bendAt: BendAt = 'middle'): Point[] {
  const obstacles = boxes.map(rectOf)
  if (from.y === to.y && clear([from, to], obstacles)) return [from, to]
  const mid = (from.x + to.x) / 2
  const roomy = from.x + LEAD <= to.x - ARRIVAL
  const lo = roomy ? from.x + LEAD : Math.min(from.x, to.x)
  const hi = roomy ? to.x - ARRIVAL : Math.max(from.x, to.x)
  const wanted = bendAt === 'source' ? from.x + FAN : bendAt === 'target' ? to.x - FAN : mid
  const preferred = roomy ? Math.min(Math.max(wanted, lo), hi) : mid
  // In a narrow gap the turn stays off the two ends, so the route still leaves and arrives horizontally.
  const inGap = (x: number): boolean => (roomy ? x >= lo && x <= hi : x > lo && x < hi)
  const gap = unique(
    [preferred, mid, ...obstacles.flatMap((r) => [r.left - MARGIN, r.right + MARGIN])].filter(inGap),
  ).sort((a, b) => Math.abs(a - preferred) - Math.abs(b - preferred) || a - b)
  for (const x of gap) {
    const points = simplify([from, { x, y: from.y }, { x, y: to.y }, to])
    if (clear(points, obstacles)) return points
  }
  if (roomy) {
    const a = { x: from.x + LEAD, y: from.y }
    const b = { x: to.x - ARRIVAL, y: to.y }
    // Between the stubs a route keeps clear of boxes by room for a label on it where it can, else by nothing.
    for (const keep of [KEEP, 0]) {
      const between = searchRoute(a, b, boxes, false, keep)
      const stubbed = between === null ? null : straighten(simplify([from, ...between, to]), boxes)
      if (stubbed !== null && clear(stubbed, obstacles)) return slideTurn(stubbed, bendAt, obstacles)
    }
  }
  const found = searchRoute(from, to, boxes)
  return found !== null
    ? slideTurn(straighten(found, boxes), bendAt, obstacles)
    : simplify([from, { x: mid, y: from.y }, { x: mid, y: to.y }, to])
}

/**
 * A searched route with its first vertical segment moved to `FAN` from the source when `bendAt` is the source, or its
 * last to `FAN` before the target when it is the target, where that stays clear. The search finds routes of equal
 * length that turn anywhere along a run; turning next to the source keeps a fanning route off its siblings' run.
 */
function slideTurn(points: Point[], bendAt: BendAt, obstacles: Rect[]): Point[] {
  const n = points.length
  if (n < 4 || bendAt === 'middle') return points
  const k = bendAt === 'source' ? 1 : n - 3
  const [before, a, b, after] = [points[k - 1], points[k], points[k + 1], points[k + 2]]
  if (a.x !== b.x || before.y !== a.y || b.y !== after.y) return points
  const x = bendAt === 'source' ? points[0].x + FAN : points[n - 1].x - FAN
  // Both horizontal neighbours keep their direction, so the route never doubles back.
  if (Math.sign(x - before.x) !== Math.sign(a.x - before.x) || Math.sign(after.x - x) !== Math.sign(after.x - b.x)) {
    return points
  }
  const moved = points.map((p, i) => (i === k || i === k + 1 ? { x, y: p.y } : p))
  return clear(moved, obstacles) ? moved : points
}

/**
 * The route of a second edge between the same two nodes as `base`, drawn `offset` below (above, when negative) the
 * last run of `base` so its label has a run of its own: it leaves `base` at the corner where that run starts (turning
 * `FAN` from the source when `base` is straight), runs at the offset, and steps back onto the target's line `FAN`
 * before it. Null when the run is too short for that, or the route would cross one of `boxes`.
 */
export function parallelLane(base: Point[], offset: number, boxes: NodeBox[]): Point[] | null {
  const n = base.length
  if (n < 2 || offset === 0) return null
  const to = base[n - 1]
  const start = n === 2 ? { x: base[0].x + FAN, y: base[0].y } : base[n - 2]
  const back = to.x - FAN
  if (back - start.x < JOG) return null
  const head = n === 2 ? [base[0], start] : base.slice(0, n - 2)
  const lane = simplify([
    ...head,
    { x: start.x, y: to.y + offset },
    { x: back, y: to.y + offset },
    { x: back, y: to.y },
    to,
  ])
  return clear(lane, boxes.map(rectOf)) ? lane : null
}

const segmentLength = (a: Point, b: Point): number => Math.abs(b.x - a.x) + Math.abs(b.y - a.y)

/** Whether the first and the last segment are horizontal and at least as long as `min` or as they were in `before`. */
function endsKept(before: Point[], after: Point[]): boolean {
  const n = before.length
  const m = after.length
  if (m < 2) return false
  const first = segmentLength(after[0], after[1])
  const last = segmentLength(after[m - 2], after[m - 1])
  return (
    after[0].y === after[1].y &&
    after[m - 2].y === after[m - 1].y &&
    first >= Math.min(LEAD, segmentLength(before[0], before[1])) &&
    last >= Math.min(ARRIVAL, segmentLength(before[n - 2], before[n - 1]))
  )
}

/**
 * The route with its jogs taken out where that keeps it clear of `boxes`. A jog is a segment inside the route shorter
 * than `JOG`; it goes by moving the segment before it, or the one after, across by the jog's length, so its two
 * neighbours meet; where neither move stays clear, the jog grows to `JOG`. A last segment shorter than `ARRIVAL` grows by moving the vertical segment before it back. The two
 * ends never move, and the first and last segments stay horizontal and no shorter than `LEAD` and `ARRIVAL` unless
 * they were already.
 */
export function straighten(points: Point[], boxes: NodeBox[]): Point[] {
  const obstacles = boxes.map(rectOf)
  let route = simplify(points)
  const accept = (candidate: Point[]): boolean => {
    const next = simplify(candidate)
    if (!clear(next, obstacles) || !endsKept(route, next)) return false
    route = next
    return true
  }
  for (let round = 0; round < points.length; round++) {
    let changed = false
    for (let k = 1; k + 2 < route.length; k++) {
      const a = route[k]
      const b = route[k + 1]
      const length = segmentLength(a, b)
      if (length >= JOG) continue
      const v = { x: b.x - a.x, y: b.y - a.y }
      const shift = (i: number, by: number): Point => ({ x: route[i].x + by * v.x, y: route[i].y + by * v.y })
      const grow = (JOG - length) / length
      const removed =
        (k - 1 >= 1 && accept(route.map((p, i) => (i === k - 1 || i === k ? shift(i, 1) : p)))) ||
        (k + 2 <= route.length - 2 && accept(route.map((p, i) => (i === k + 1 || i === k + 2 ? shift(i, -1) : p))))
      // A jog that can't go is drawn as a step at least `JOG` long, so it reads as a step and not a wobble.
      const grown =
        removed ||
        (k + 2 <= route.length - 2 && accept(route.map((p, i) => (i === k + 1 || i === k + 2 ? shift(i, grow) : p)))) ||
        (k - 1 >= 1 && accept(route.map((p, i) => (i === k - 1 || i === k ? shift(i, -grow) : p))))
      if (grown) {
        changed = true
        break
      }
    }
    if (!changed) break
  }
  const n = route.length
  if (n >= 4 && route[n - 3].x === route[n - 2].x && segmentLength(route[n - 2], route[n - 1]) < ARRIVAL) {
    const x = route[n - 1].x - ARRIVAL
    // The segment before the vertical keeps its direction, so the route never doubles back on itself.
    if (Math.sign(x - route[n - 4].x) === Math.sign(route[n - 3].x - route[n - 4].x)) {
      accept(route.map((p, i) => (i === n - 3 || i === n - 2 ? { x, y: p.y } : p)))
    }
  }
  return route
}

function inWindow(r: Rect, from: Point, to: Point, reach: number): boolean {
  return (
    r.right > Math.min(from.x, to.x) - reach &&
    r.left < Math.max(from.x, to.x) + reach &&
    r.bottom > Math.min(from.y, to.y) - reach &&
    r.top < Math.max(from.y, to.y) + reach
  )
}

/** How far a window must reach from the two ends to hold every box. */
function extent(obstacles: Rect[], from: Point, to: Point): number {
  const xs = [from.x, to.x, ...obstacles.flatMap((r) => [r.left, r.right])]
  const ys = [from.y, to.y, ...obstacles.flatMap((r) => [r.top, r.bottom])]
  return Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) + MARGIN * 2
}
