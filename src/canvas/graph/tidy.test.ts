import { describe, expect, it } from 'vitest'
import {
  ALIGN_TOLERANCE,
  PARALLEL_GAP,
  RUN_CLEARANCE,
  alignNear,
  clearStraightRuns,
  straightenChains,
  tidyCentres,
  type TidyBox,
  type TidyEdge,
} from '@/canvas/graph/tidy'

const box = (index: number, x: number, y: number, width = 240, height = 72): TidyBox => ({ index, x, y, width, height })
const byIndex = (boxes: TidyBox[]) => new Map(boxes.map((b) => [b.index, b]))
const link = (source: number, target: number): TidyEdge => ({ source, target })

describe('alignNear', () => {
  it('moves a target onto its source’s line when they differ by less than ALIGN_TOLERANCE', () => {
    const boxes = byIndex([box(0, 0, 100), box(1, 400, 107)])
    alignNear(boxes, [link(0, 1)])
    expect(boxes.get(1)?.y).toBe(100)
    expect(boxes.get(0)?.y).toBe(100)
  })

  it('leaves centres ALIGN_TOLERANCE or more apart as they are', () => {
    const boxes = byIndex([box(0, 0, 100), box(1, 400, 100 + ALIGN_TOLERANCE)])
    alignNear(boxes, [link(0, 1)])
    expect(boxes.get(1)?.y).toBe(100 + ALIGN_TOLERANCE)
  })

  it('moves the smaller row, keeping every box of a row on one line', () => {
    // 0 → 1 → 2 share a line; 3 sits 4 px below 2 and joins it.
    const boxes = byIndex([box(0, 0, 50), box(1, 400, 50), box(2, 800, 50), box(3, 1200, 54)])
    alignNear(boxes, [link(0, 1), link(1, 2), link(2, 3)])
    expect([...boxes.values()].map((b) => b.y)).toEqual([50, 50, 50, 50])

    // Here the target's row is larger, so the lone source moves.
    const other = byIndex([box(0, 0, 54), box(1, 400, 50), box(2, 800, 50)])
    alignNear(other, [link(0, 1), link(1, 2)])
    expect([...other.values()].map((b) => b.y)).toEqual([50, 50, 50])
  })

  it('moves a whole row without undoing the alignment inside it', () => {
    // 0 → 1 → 2 share a line; 3 → 4 share one 6 px below it, and the smaller pair moves up together.
    const boxes = byIndex([box(0, -800, 0), box(1, -400, 0), box(2, 0, 0), box(3, 400, 6), box(4, 800, 6)])
    alignNear(boxes, [link(0, 1), link(1, 2), link(2, 3), link(3, 4)])
    expect([...boxes.values()].map((b) => b.y)).toEqual([0, 0, 0, 0, 0])
  })

  it('does not move a row onto a box it would crowd, and tries the other end instead', () => {
    // Moving 1 up to 0's line would touch 2, which sits right above it; 0 moves down instead.
    const boxes = byIndex([box(0, 0, 100), box(1, 400, 108), box(2, 400, 108 - 72 - 10)])
    alignNear(boxes, [link(0, 1)])
    expect(boxes.get(1)?.y).toBe(108)
    expect(boxes.get(0)?.y).toBe(108)
  })

  it('leaves both ends when neither can move', () => {
    const boxes = byIndex([box(0, 0, 100), box(1, 400, 108), box(2, 400, 30), box(3, 0, 180)])
    alignNear(boxes, [link(0, 1)])
    expect(boxes.get(0)?.y).toBe(100)
    expect(boxes.get(1)?.y).toBe(108)
  })

  it('ignores back edges, self edges and edges to unknown boxes', () => {
    const boxes = byIndex([box(0, 0, 100), box(1, 400, 105)])
    alignNear(boxes, [link(1, 0), link(0, 0), link(0, 9)])
    expect(boxes.get(1)?.y).toBe(105)
  })
})

describe('clearStraightRuns', () => {
  it('moves a box that hangs over a straight edge, and everything above it, clear of the edge', () => {
    // The screenshot's case: the gateway and End share a line; the task above sits 33 px from it.
    const gateway = box(0, 0, 109, 200, 64)
    const task = box(1, 489, 76)
    const end = box(2, 749, 109, 120, 48)
    const above = box(3, 489, -100)
    const boxes = byIndex([gateway, task, end, above])
    clearStraightRuns(boxes, [link(0, 2), link(0, 1), link(1, 2)])
    expect(task.y + task.height / 2).toBe(109 - RUN_CLEARANCE)
    expect(above.y - task.y).toBe(-176)
    expect(gateway.y).toBe(109)
    expect(end.y).toBe(109)
  })

  it('moves a box below the line, and everything below it, down', () => {
    const s = box(0, 0, 0)
    const t = box(1, 800, 0)
    const low = box(2, 400, 40)
    const lower = box(3, 400, 300)
    const boxes = byIndex([s, t, low, lower])
    clearStraightRuns(boxes, [link(0, 1)])
    expect(low.y - low.height / 2).toBe(RUN_CLEARANCE)
    expect(lower.y - low.y).toBe(260)
  })

  it('keeps PARALLEL_GAP more room beside a straight edge for each pair of lanes its twins take', () => {
    const s = box(0, 0, 0)
    const t = box(1, 800, 0)
    const above = box(2, 400, -90)
    const boxes = byIndex([s, t, above])
    clearStraightRuns(boxes, [link(0, 1), link(0, 1)])
    expect(0 - (above.y + above.height / 2)).toBe(RUN_CLEARANCE + PARALLEL_GAP)
  })

  it('leaves a box centred on the line, and boxes outside the edge’s span', () => {
    const boxes = byIndex([box(0, 0, 0), box(1, 800, 0), box(2, 400, 0), box(3, 1200, 10)])
    clearStraightRuns(boxes, [link(0, 1)])
    expect([...boxes.values()].map((b) => b.y)).toEqual([0, 0, 0, 10])
  })

  it('clears every straight edge, keeping boxes that shared a line on one', () => {
    const boxes = byIndex([
      box(0, 0, 0),
      box(1, 1200, 0),
      box(2, 400, -40),
      box(3, 800, -40),
      box(4, 0, 300),
      box(5, 1200, 300),
      box(6, 600, 330),
    ])
    clearStraightRuns(boxes, [link(0, 1), link(2, 3), link(4, 5)])
    const [a, b, c, d, e, f, g] = [...boxes.values()]
    expect(a.y).toBe(b.y)
    expect(c.y).toBe(d.y)
    expect(e.y).toBe(f.y)
    expect(a.y - (c.y + c.height / 2)).toBeGreaterThanOrEqual(RUN_CLEARANCE)
    expect(g.y - g.height / 2 - e.y).toBeGreaterThanOrEqual(RUN_CLEARANCE)
  })
})

describe('straightenChains', () => {
  it('levels a node with its only source when that source has no other edge out, however far apart', () => {
    // The task → "Replacement Sent" gateway shape: one edge out, one edge in, 70 px apart.
    const task = box(0, 0, 70)
    const gateway = box(1, 400, 0, 200, 64)
    const boxes = byIndex([task, gateway])
    straightenChains(boxes, [link(0, 1)])
    expect(gateway.y).toBe(task.y)
  })

  it('makes one branch of a split straight: the one leading the longest chain', () => {
    const split = box(0, 0, 0, 200, 64)
    const short = box(1, 400, 160)
    const long = box(2, 400, -80)
    const next = box(3, 800, -80)
    const boxes = byIndex([split, short, long, next])
    straightenChains(boxes, [link(0, 1), link(0, 2), link(2, 3)])
    expect(long.y).toBe(split.y)
    expect(next.y).toBe(split.y)
    expect(short.y).toBe(160)
  })

  it('makes one edge into a join straight', () => {
    const p = box(0, 400, -100)
    const r = box(1, 0, 100)
    const q = box(2, 400, 100)
    const join = box(3, 800, 0, 200, 64)
    const boxes = byIndex([p, r, q, join])
    straightenChains(boxes, [link(0, 3), link(1, 2), link(2, 3)])
    expect(join.y).toBe(q.y)
    expect(r.y).toBe(q.y)
  })

  it('moves no box past another in its column, and leaves no box crowded', () => {
    const s = box(0, 0, 0)
    const between = box(1, 400, 100)
    const t = box(2, 400, 200)
    const boxes = byIndex([s, between, t])
    straightenChains(boxes, [link(0, 2)])
    expect(t.y).toBeGreaterThan(between.y)
    expect(s.y).toBe(t.y)
  })

  it('makes no edge level with a box between its ends on the same line', () => {
    // u → m → v and u → v: levelling v with m would put m on u → v's line.
    const u = box(0, 0, 0)
    const m = box(1, 400, 0)
    const v = box(2, 800, 50)
    const boxes = byIndex([u, m, v])
    straightenChains(boxes, [link(0, 1), link(1, 2), link(0, 2)])
    expect(v.y).toBe(50)
    expect(m.y).toBe(0)
  })

  it('leaves straight edges straight', () => {
    const a = box(0, 0, 0)
    const b = box(1, 400, 0)
    const c = box(2, 800, 90)
    const boxes = byIndex([a, b, c])
    straightenChains(boxes, [link(0, 1), link(1, 2)])
    expect(a.y).toBe(b.y)
    expect(c.y).toBe(b.y)
  })
})

describe('tidyCentres', () => {
  it('returns new centres and leaves the given boxes alone', () => {
    const boxes = [box(0, 0, 100), box(1, 400, 104)]
    const centres = tidyCentres(boxes, [link(0, 1)])
    expect(centres.get(1)).toEqual({ x: 400, y: 100 })
    expect(boxes[1].y).toBe(104)
  })

  it('gives the same centres on every run', () => {
    const boxes = [box(0, 0, 109, 200, 64), box(1, 489, 76), box(2, 749, 109, 120, 48), box(3, 300, 113)]
    const edges = [link(0, 2), link(0, 1), link(1, 2), link(3, 1)]
    expect([...tidyCentres(boxes, edges)]).toEqual([...tidyCentres(boxes, edges)])
  })
})
