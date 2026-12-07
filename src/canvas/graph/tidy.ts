/** A node to tidy: its index and its box, `x` and `y` being the centre. */
export interface TidyBox {
  index: number
  x: number
  y: number
  width: number
  height: number
}

export interface TidyEdge {
  source: number
  target: number
}

/** Two linked centres closer than this in height are put on one line, so the edge between them has no small jog. */
export const ALIGN_TOLERANCE = 12

/** The least room kept between a straight edge and a box above or below it, enough for a label on the edge. */
export const RUN_CLEARANCE = 24

/** The least room kept between two boxes when one moves to line up with a neighbour. */
const ALIGN_MARGIN = 8

/** The edges that run left to right between two boxes, in the order given. */
function forwardEdges(boxes: ReadonlyMap<number, TidyBox>, edges: readonly TidyEdge[]): [TidyBox, TidyBox][] {
  const out: [TidyBox, TidyBox][] = []
  for (const e of edges) {
    const s = boxes.get(e.source)
    const t = boxes.get(e.target)
    if (s !== undefined && t !== undefined && s !== t && t.x > s.x) out.push([s, t])
  }
  return out
}

function crowds(a: TidyBox, b: TidyBox, margin: number): boolean {
  return (
    Math.abs(a.x - b.x) * 2 < a.width + b.width + margin * 2 &&
    Math.abs(a.y - b.y) * 2 < a.height + b.height + margin * 2
  )
}

/**
 * Lines up the two ends of each left-to-right edge whose centres differ in height by less than `ALIGN_TOLERANCE`. Each
 * end belongs to a row: the boxes joined to it by edges whose ends share a height. The smaller row moves to the other's
 * height (the target's on a tie), else the larger, where it crowds no box outside it. A row moves as a whole, so no
 * alignment is undone, and each move joins two rows into one.
 */
export function alignNear(boxes: ReadonlyMap<number, TidyBox>, edges: readonly TidyEdge[]): void {
  const forward = forwardEdges(boxes, edges)
  const neighbours = new Map<TidyBox, TidyBox[]>()
  for (const [s, t] of forward) {
    neighbours.set(s, [...(neighbours.get(s) ?? []), t])
    neighbours.set(t, [...(neighbours.get(t) ?? []), s])
  }
  const rowOf = (start: TidyBox): TidyBox[] => {
    const row = [start]
    const seen = new Set(row)
    for (let i = 0; i < row.length; i++) {
      for (const n of neighbours.get(row[i]) ?? []) {
        if (n.y !== start.y || seen.has(n)) continue
        seen.add(n)
        row.push(n)
      }
    }
    return row
  }
  const fits = (row: readonly TidyBox[], dy: number): boolean => {
    const members = new Set(row)
    for (const b of row) {
      const moved = { ...b, y: b.y + dy }
      for (const other of boxes.values()) if (!members.has(other) && crowds(moved, other, ALIGN_MARGIN)) return false
    }
    return true
  }
  // Each move joins two rows, so there are fewer moves than boxes.
  for (let moves = 0; moves < boxes.size; moves++) {
    let moved = false
    for (const [s, t] of forward) {
      const dy = t.y - s.y
      if (dy === 0 || Math.abs(dy) >= ALIGN_TOLERANCE) continue
      const sources = rowOf(s)
      const targets = rowOf(t)
      const options: [TidyBox[], number][] =
        sources.length < targets.length
          ? [
              [sources, dy],
              [targets, -dy],
            ]
          : [
              [targets, -dy],
              [sources, dy],
            ]
      const fitting = options.find(([row, by]) => fits(row, by))
      if (fitting === undefined) continue
      for (const b of fitting[0]) b.y += fitting[1]
      moved = true
      break
    }
    if (!moved) return
  }
}

/** The first box that stands within `RUN_CLEARANCE` of a straight edge, off the edge's own line. */
function firstBlocked(
  boxes: ReadonlyMap<number, TidyBox>,
  forward: readonly [TidyBox, TidyBox][],
): { line: number; box: TidyBox } | null {
  for (const [s, t] of forward) {
    if (s.y !== t.y) continue
    const from = s.x + s.width / 2
    const to = t.x - t.width / 2
    for (const b of boxes.values()) {
      if (b === s || b === t || b.y === s.y) continue
      if (b.x + b.width / 2 <= from || b.x - b.width / 2 >= to) continue
      if (Math.abs(b.y - s.y) < b.height / 2 + RUN_CLEARANCE) return { line: s.y, box: b }
    }
  }
  return null
}

/**
 * Makes room for every straight left-to-right edge: while a box stands within `RUN_CLEARANCE` of one, every box on that
 * box's side of the edge's line moves away from it together. The boxes on each side keep their places relative to each
 * other, so no two boxes that shared a height stop sharing it and none comes to overlap another. A box centred on the
 * line itself is left for the router to go around.
 */
export function clearStraightRuns(boxes: ReadonlyMap<number, TidyBox>, edges: readonly TidyEdge[]): void {
  const forward = forwardEdges(boxes, edges)
  // Each move clears one box from one edge for good, as boxes only ever move apart.
  const limit = forward.length * boxes.size
  for (let round = 0; round < limit; round++) {
    const hit = firstBlocked(boxes, forward)
    if (hit === null) return
    const { line, box } = hit
    if (box.y < line) {
      const delta = box.y + box.height / 2 + RUN_CLEARANCE - line
      for (const b of boxes.values()) if (b.y < line) b.y -= delta
    } else {
      const delta = line + RUN_CLEARANCE - (box.y - box.height / 2)
      for (const b of boxes.values()) if (b.y > line) b.y += delta
    }
  }
}

/**
 * Centres from an automatic layout made fit for straight orthogonal edges: nearly aligned neighbours share a height,
 * then each straight edge gets clear room above and below. Returns the new centres by index; the boxes are not changed.
 */
export function tidyCentres(
  boxes: readonly TidyBox[],
  edges: readonly TidyEdge[],
): Map<number, { x: number; y: number }> {
  const copies = new Map(boxes.map((b) => [b.index, { ...b }]))
  alignNear(copies, edges)
  clearStraightRuns(copies, edges)
  return new Map([...copies].map(([index, b]) => [index, { x: b.x, y: b.y }]))
}
