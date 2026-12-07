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

/** How far apart the lanes of edges that join the same two nodes run, so each label has a run of its own. */
export const PARALLEL_GAP = 32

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

/** The boxes joined to `start` by left-to-right edges whose ends share its height, `start` first. */
function rowOf(start: TidyBox, neighbours: ReadonlyMap<TidyBox, TidyBox[]>): TidyBox[] {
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
      const sources = rowOf(s, neighbours)
      const targets = rowOf(t, neighbours)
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

/** The room kept around a row that moves to make an edge straight, so routes and labels still pass beside it. */
const STRAIGHTEN_MARGIN = RUN_CLEARANCE

/**
 * The edges `straightenChains` tries to make straight, most wanted first: each edge whose source has no other edge out
 * and whose target has no other edge in; then, at each split with no branch level with it, the branch whose target has
 * no other edge in and starts the longest such chain; then, at each join with no edge in level with it, the edge whose
 * source has no other edge out and ends the longest chain. Ties go to the edge given first.
 */
function straightCandidates(forward: readonly [TidyBox, TidyBox][]): [TidyBox, TidyBox][] {
  const outs = new Map<TidyBox, TidyBox[]>()
  const ins = new Map<TidyBox, TidyBox[]>()
  for (const [s, t] of forward) {
    outs.set(s, [...(outs.get(s) ?? []), t])
    ins.set(t, [...(ins.get(t) ?? []), s])
  }
  const single = (map: Map<TidyBox, TidyBox[]>, b: TidyBox): boolean => (map.get(b) ?? []).length === 1
  const chainOf = (start: TidyBox, step: Map<TidyBox, TidyBox[]>, back: Map<TidyBox, TidyBox[]>): number => {
    let length = 0
    const seen = new Set<TidyBox>([start])
    for (let at = start; single(step, at);) {
      const next = (step.get(at) as TidyBox[])[0]
      if (!single(back, next) || seen.has(next)) break
      seen.add(next)
      at = next
      length++
    }
    return length
  }
  const chains = forward.filter(([s, t]) => single(outs, s) && single(ins, t))
  const pick = (options: [TidyBox, TidyBox][], far: (pair: [TidyBox, TidyBox]) => number) =>
    options.reduce<[TidyBox, TidyBox] | null>(
      (best, pair) => (best === null || far(pair) > far(best) ? pair : best),
      null,
    )
  const splits: [TidyBox, TidyBox][] = []
  for (const [s, targets] of outs) {
    if (targets.length < 2 || targets.some((t) => t.y === s.y)) continue
    const options = forward.filter(([a, t]) => a === s && single(ins, t))
    const best = pick(options, ([, t]) => chainOf(t, outs, ins))
    if (best !== null) splits.push(best)
  }
  const joins: [TidyBox, TidyBox][] = []
  for (const [t, sources] of ins) {
    if (sources.length < 2 || sources.some((s) => s.y === t.y)) continue
    const options = forward.filter(([s, b]) => b === t && single(outs, s))
    const best = pick(options, ([s]) => chainOf(s, ins, outs))
    if (best !== null) joins.push(best)
  }
  return [...chains, ...splits, ...joins]
}

/**
 * Makes more edges straight (see `straightCandidates`): the two ends of each, at any distance apart, are put level by
 * moving the smaller of their rows (see `alignNear`) to the other's height, else the larger. A row moves only where it
 * passes no box on its way and ends `STRAIGHTEN_MARGIN` clear of every box outside it, so the order of boxes in a column
 * stays, nothing comes to overlap, and no straight edge stops being straight; and only where it puts no other edge's
 * two ends level with a box between them on their line, which would force that edge round the box.
 */
export function straightenChains(boxes: ReadonlyMap<number, TidyBox>, edges: readonly TidyEdge[]): void {
  const forward = forwardEdges(boxes, edges)
  const neighbours = new Map<TidyBox, TidyBox[]>()
  for (const [s, t] of forward) {
    neighbours.set(s, [...(neighbours.get(s) ?? []), t])
    neighbours.set(t, [...(neighbours.get(t) ?? []), s])
  }
  const passes = (row: readonly TidyBox[], dy: number): boolean => {
    const members = new Set(row)
    for (const b of row) {
      // The box's sweep from where it is to where it goes.
      const sweep = { ...b, y: b.y + dy / 2, height: b.height + Math.abs(dy) }
      for (const other of boxes.values()) {
        if (!members.has(other) && crowds(sweep, other, STRAIGHTEN_MARGIN)) return false
      }
    }
    return true
  }
  for (let moves = 0; moves < boxes.size; moves++) {
    let moved = false
    for (const [s, t] of straightCandidates(forward)) {
      const dy = t.y - s.y
      if (dy === 0) continue
      const sources = rowOf(s, neighbours)
      const targets = rowOf(t, neighbours)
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
      const before = levelThroughBox(boxes, forward)
      const fitting = options.find(([row, by]) => {
        if (!passes(row, by)) return false
        for (const b of row) b.y += by
        const blocks = levelThroughBox(boxes, forward) > before
        for (const b of row) b.y -= by
        return !blocks
      })
      if (fitting === undefined) continue
      for (const b of fitting[0]) b.y += fitting[1]
      moved = true
      break
    }
    if (!moved) return
  }
}

/**
 * How many left-to-right edges have their two ends level with a box between them on the same line, which only a detour
 * gets past.
 */
function levelThroughBox(boxes: ReadonlyMap<number, TidyBox>, forward: readonly [TidyBox, TidyBox][]): number {
  let count = 0
  for (const [s, t] of forward) {
    if (s.y !== t.y) continue
    for (const b of boxes.values()) {
      if (b !== s && b !== t && b.y === s.y && b.x > s.x && b.x < t.x) {
        count++
        break
      }
    }
  }
  return count
}

/** How many left-to-right edges join each pair of boxes, keyed by the pair. */
function twinCounts(forward: readonly [TidyBox, TidyBox][]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const [s, t] of forward) counts.set(`${s.index}>${t.index}`, (counts.get(`${s.index}>${t.index}`) ?? 0) + 1)
  return counts
}

/**
 * The first box that stands within the clearance of a straight edge, off the edge's own line. The clearance is
 * `RUN_CLEARANCE`, plus `PARALLEL_GAP` for each pair of lanes the edges between the same two boxes take beside it.
 */
function firstBlocked(
  boxes: ReadonlyMap<number, TidyBox>,
  forward: readonly [TidyBox, TidyBox][],
): { line: number; box: TidyBox; clearance: number } | null {
  const twins = twinCounts(forward)
  for (const [s, t] of forward) {
    if (s.y !== t.y) continue
    const clearance = RUN_CLEARANCE + Math.ceil(((twins.get(`${s.index}>${t.index}`) ?? 1) - 1) / 2) * PARALLEL_GAP
    const from = s.x + s.width / 2
    const to = t.x - t.width / 2
    for (const b of boxes.values()) {
      if (b === s || b === t || b.y === s.y) continue
      if (b.x + b.width / 2 <= from || b.x - b.width / 2 >= to) continue
      if (Math.abs(b.y - s.y) < b.height / 2 + clearance) return { line: s.y, box: b, clearance }
    }
  }
  return null
}

/**
 * Makes room for every straight left-to-right edge: while a box stands within its clearance (see `firstBlocked`),
 * every box on that box's side of the edge's line moves away from it together. The boxes on each side keep their
 * places relative to each other, so no two boxes that shared a height stop sharing it and none comes to overlap
 * another. A box centred on the line itself is left for the router to go around.
 */
export function clearStraightRuns(boxes: ReadonlyMap<number, TidyBox>, edges: readonly TidyEdge[]): void {
  const forward = forwardEdges(boxes, edges)
  // Each move clears one box from one edge for good, as boxes only ever move apart.
  const limit = forward.length * boxes.size
  for (let round = 0; round < limit; round++) {
    const hit = firstBlocked(boxes, forward)
    if (hit === null) return
    const { line, box, clearance } = hit
    if (box.y < line) {
      const delta = box.y + box.height / 2 + clearance - line
      for (const b of boxes.values()) if (b.y < line) b.y -= delta
    } else {
      const delta = line + clearance - (box.y - box.height / 2)
      for (const b of boxes.values()) if (b.y > line) b.y += delta
    }
  }
}

/**
 * Centres from an automatic layout made fit for straight orthogonal edges: nearly aligned neighbours share a height,
 * chains, one branch of each split and one edge into each join are made straight where there is room, then each
 * straight edge gets clear room above and below. Returns the new centres by index; the boxes are not changed.
 */
export function tidyCentres(
  boxes: readonly TidyBox[],
  edges: readonly TidyEdge[],
): Map<number, { x: number; y: number }> {
  const copies = new Map(boxes.map((b) => [b.index, { ...b }]))
  alignNear(copies, edges)
  straightenChains(copies, edges)
  clearStraightRuns(copies, edges)
  return new Map([...copies].map(([index, b]) => [index, { x: b.x, y: b.y }]))
}
