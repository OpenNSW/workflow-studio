import type { NodeBox, Point } from '@/canvas/graph/layout'

/** How far a route keeps from the boxes it passes. */
const MARGIN = 12
const BEND_COST = 24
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

/** The cheapest axis-aligned path over the grid of box edges; null when the grid holds none. */
function search(from: Point, to: Point, obstacles: Rect[], endEast: boolean): Point[] | null {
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
      if (obstacles.some((r) => crosses(a, b, r))) return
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
 * The cheapest axis-aligned route from `from` to `to` that avoids every box, found on the grid of box edges. The search
 * window widens until a route clear of every box turns up; the last window holds them all. Null when none exists.
 * The route arrives heading east unless `endEast` is false.
 */
export function searchRoute(from: Point, to: Point, boxes: NodeBox[], endEast = true): Point[] | null {
  const obstacles = boxes.map(rectOf)
  for (let reach = WINDOW; ; reach *= 4) {
    const everything = reach >= extent(obstacles, from, to)
    const near = everything ? obstacles : obstacles.filter((r) => inWindow(r, from, to, reach))
    const found = search(from, to, near, endEast)
    if (found !== null && clear(found, obstacles)) return found
    if (everything) return null
  }
}

/**
 * An orthogonal route from `from` (a source's right handle) to `to` (a target's left handle) that crosses none of
 * `boxes`, the two end boxes included. It prefers one vertical segment in the gap between the two; otherwise it
 * searches for the route with the fewest bends. Falls back to the gap route only when no clear route exists.
 */
export function routeAround(from: Point, to: Point, boxes: NodeBox[]): Point[] {
  const obstacles = boxes.map(rectOf)
  const mid = (from.x + to.x) / 2
  const gap = unique(
    [mid, ...obstacles.flatMap((r) => [r.left - MARGIN, r.right + MARGIN])].filter((x) => x >= from.x && x <= to.x),
  ).sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid))
  for (const x of gap) {
    const points = simplify([from, { x, y: from.y }, { x, y: to.y }, to])
    if (clear(points, obstacles)) return points
  }
  return searchRoute(from, to, boxes) ?? simplify([from, { x: mid, y: from.y }, { x: mid, y: to.y }, to])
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
