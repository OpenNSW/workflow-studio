import { describe, expect, it } from 'vitest'
import type { NodeBox, Point } from '@/canvas/graph/layout'
import {
  ARRIVAL,
  FAN,
  JOG,
  LEAD,
  isClear,
  parallelLane,
  routeAround,
  searchRoute,
  simplify,
  straighten,
} from '@/canvas/graph/orthogonal'

const box = (index: number, x: number, y: number, width = 100, height = 60): NodeBox => ({
  index,
  id: `n${index}`,
  x,
  y,
  width,
  height,
  placed: 'stored',
})

function hits(p: Point, q: Point, b: NodeBox): boolean {
  return (
    Math.max(p.x, q.x) > b.x - b.width / 2 + 1 &&
    Math.min(p.x, q.x) < b.x + b.width / 2 - 1 &&
    Math.max(p.y, q.y) > b.y - b.height / 2 + 1 &&
    Math.min(p.y, q.y) < b.y + b.height / 2 - 1
  )
}

function crossed(route: Point[], boxes: NodeBox[]): NodeBox | undefined {
  return boxes.find((b) => route.some((p, i) => i > 0 && hits(route[i - 1], p, b)))
}

/** A small deterministic generator, so a failing case can be rerun. */
function random(seed: number): () => number {
  let state = seed
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296
    return state / 4294967296
  }
}

describe('routeAround', () => {
  it('uses one vertical segment in the gap when nothing is in the way', () => {
    expect(routeAround({ x: 0, y: 0 }, { x: 200, y: 100 }, [])).toEqual([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 200, y: 100 },
    ])
  })

  it('draws a straight line between nodes at the same height', () => {
    expect(routeAround({ x: 0, y: 0 }, { x: 200, y: 0 }, [])).toEqual([
      { x: 0, y: 0 },
      { x: 200, y: 0 },
    ])
  })

  it('moves the vertical segment out of the way of a box in the gap', () => {
    const route = routeAround({ x: 0, y: 0 }, { x: 400, y: 200 }, [box(1, 200, 100, 100, 400)])
    expect(crossed(route, [box(1, 200, 100, 100, 400)])).toBeUndefined()
  })

  it('searches around a box that blocks every gap route', () => {
    const blocker = box(1, 200, 0, 100, 60)
    const route = routeAround({ x: 0, y: 0 }, { x: 400, y: 0 }, [blocker])
    expect(route[0]).toEqual({ x: 0, y: 0 })
    expect(route[route.length - 1]).toEqual({ x: 400, y: 0 })
    expect(route.length).toBeGreaterThan(2)
    expect(crossed(route, [blocker])).toBeUndefined()
    expect(route.every((p, i) => i === 0 || p.x === route[i - 1].x || p.y === route[i - 1].y)).toBe(true)
  })

  it('widens the search past the first window to reach a route', () => {
    // A tall wall far taller than the first search window, with its end beyond it.
    const wall = box(1, 200, 0, 40, 4000)
    const route = routeAround({ x: 0, y: 0 }, { x: 400, y: 0 }, [wall])
    expect(crossed(route, [wall])).toBeUndefined()
    expect(route[route.length - 1]).toEqual({ x: 400, y: 0 })
  })

  it('goes around its own end boxes when the target’s handle lies left of the source’s', () => {
    const s = box(1, 0, 0, 100, 60)
    const t = box(2, 60, 150, 100, 60)
    const from = { x: 50, y: 0 }
    const to = { x: 10, y: 150 }
    const route = routeAround(from, to, [s, t])
    expect(isClear(route, [s, t])).toBe(true)
    expect(route[0]).toEqual(from)
    expect(route[route.length - 1]).toEqual(to)
  })

  it('reports no route from searchRoute when the boxes wall the start in', () => {
    const wall = [box(1, 0, 0, 20000, 20000)]
    expect(searchRoute({ x: 0, y: 0 }, { x: 400, y: 0 }, wall)).toBeNull()
  })

  it('falls back to the gap route when no clear route exists', () => {
    const wall = [box(1, 200, 0, 20, 100000), box(2, 100, 0, 100000, 20)]
    const route = routeAround({ x: 0, y: 0 }, { x: 400, y: 100 }, wall)
    expect(route[0]).toEqual({ x: 0, y: 0 })
    expect(route[route.length - 1]).toEqual({ x: 400, y: 100 })
  })

  it('crosses no box between randomly placed boxes', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const next = random(seed)
      // One jittered box per 400 x 240 cell keeps every pair of boxes at least 60 px apart.
      const boxes: NodeBox[] = []
      for (let row = 0; row < 5; row++) {
        for (let col = 0; col < 6; col++) {
          if (next() < 0.35) continue
          boxes.push(box(boxes.length, col * 400 + next() * 120, row * 240 + next() * 100, 140, 70))
        }
      }
      if (boxes.length < 3) continue
      const pick = () => boxes[Math.floor(next() * boxes.length)]
      for (let pair = 0; pair < 6; pair++) {
        const s = pick()
        const t = pick()
        if (t.x <= s.x + 140) continue
        const from = { x: s.x + s.width / 2, y: s.y }
        const to = { x: t.x - t.width / 2, y: t.y }
        const others = boxes
        const route = routeAround(from, to, others)
        expect(route[0], `seed ${seed}`).toEqual(from)
        expect(route[route.length - 1], `seed ${seed}`).toEqual(to)
        expect(crossed(route, others)?.id, `seed ${seed}: ${s.id} to ${t.id}`).toBeUndefined()
        expect(
          route.every((p, i) => i === 0 || p.x === route[i - 1].x || p.y === route[i - 1].y),
          `seed ${seed} is orthogonal`,
        ).toBe(true)
      }
    }
  })

  it('keeps two points when the ends coincide', () => {
    const p = { x: 5, y: 7 }
    expect(routeAround(p, p, [])).toEqual([p, p])
    expect(simplify([p, p, p])).toEqual([p, p])
    expect(simplify([])).toEqual([])
    expect(simplify([p])).toEqual([p, p])
  })
})

const length = (a: Point, b: Point): number => Math.abs(b.x - a.x) + Math.abs(b.y - a.y)

describe('routeAround: where a route turns', () => {
  const from = { x: 0, y: 0 }
  const to = { x: 400, y: 120 }

  it('turns FAN from the source when the source fans out', () => {
    expect(routeAround(from, to, [], 'source')).toEqual([from, { x: FAN, y: 0 }, { x: FAN, y: 120 }, to])
  })

  it('turns FAN before the target when routes join there', () => {
    expect(routeAround(from, to, [], 'target')).toEqual([from, { x: 400 - FAN, y: 0 }, { x: 400 - FAN, y: 120 }, to])
  })

  it('turns halfway by default', () => {
    expect(routeAround(from, to, [])[1]).toEqual({ x: 200, y: 0 })
  })

  it('moves the turn to the nearest clear place, never closer than LEAD and ARRIVAL to the ends', () => {
    // A box standing in the gap just right of the source pushes a fanning route's turn past it.
    const blocker = box(1, 60, 60, 80, 40)
    const route = routeAround(from, to, [blocker], 'source')
    expect(isClear(route, [blocker])).toBe(true)
    expect(route).toHaveLength(4)
    expect(route[1].x).toBe(60 + 40 + 12)

    // A box right before the target can't push the turn closer to it than ARRIVAL.
    const near = box(2, 360, 60, 40, 40)
    const late = routeAround(from, to, [near], 'target')
    expect(isClear(late, [near])).toBe(true)
    expect(length(late[late.length - 2], late[late.length - 1])).toBeGreaterThanOrEqual(ARRIVAL)
  })

  it('squeezes the turn into a gap narrower than LEAD plus ARRIVAL', () => {
    const route = routeAround({ x: 0, y: 0 }, { x: 30, y: 50 }, [], 'source')
    expect(route).toHaveLength(4)
    expect(route[1]).toEqual({ x: 15, y: 0 })
    expect(route[3]).toEqual({ x: 30, y: 50 })
  })

  it('arrives by at least ARRIVAL and leaves by at least LEAD when it has to search around a box', () => {
    const blocker = box(1, 200, 0, 100, 60)
    const route = routeAround({ x: 0, y: 0 }, { x: 400, y: 0 }, [blocker])
    expect(isClear(route, [blocker])).toBe(true)
    expect(route.length).toBeLessThanOrEqual(6)
    expect(route[0].y).toBe(route[1].y)
    expect(route[route.length - 2].y).toBe(route[route.length - 1].y)
    expect(length(route[0], route[1])).toBeGreaterThanOrEqual(LEAD)
    expect(length(route[route.length - 2], route[route.length - 1])).toBeGreaterThanOrEqual(ARRIVAL)
  })

  it('arrives by at least ARRIVAL and has no jog on random boxes', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const next = random(seed)
      const boxes: NodeBox[] = []
      for (let row = 0; row < 4; row++) {
        for (let col = 0; col < 5; col++) {
          if (next() < 0.35) continue
          boxes.push(box(boxes.length, col * 400 + next() * 120, row * 240 + next() * 100, 140, 70))
        }
      }
      for (let i = 0; i + 1 < boxes.length; i++) {
        const s = boxes[i]
        const t = boxes[i + 1]
        // Ends less than JOG apart in height always step by that little; that is the layout's to avoid.
        if (t.x <= s.x + 300 || (t.y !== s.y && Math.abs(t.y - s.y) < JOG)) continue
        const route = routeAround({ x: s.x + 70, y: s.y }, { x: t.x - 70, y: t.y }, boxes, 'source')
        const n = route.length
        if (n === 2 || !isClear(route, boxes)) continue
        expect(length(route[n - 2], route[n - 1]), `seed ${seed}`).toBeGreaterThanOrEqual(ARRIVAL)
        for (let k = 1; k + 2 < n; k++)
          expect(length(route[k], route[k + 1]), `seed ${seed}`).toBeGreaterThanOrEqual(JOG)
      }
    }
  })
})

describe('straighten', () => {
  it('takes out a short step between two verticals by moving the vertical before it', () => {
    const route = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 50 },
      { x: 106, y: 50 },
      { x: 106, y: 120 },
      { x: 300, y: 120 },
    ]
    expect(straighten(route, [])).toEqual([
      { x: 0, y: 0 },
      { x: 106, y: 0 },
      { x: 106, y: 120 },
      { x: 300, y: 120 },
    ])
  })

  it('moves the segment after the jog when the one before would cross a box', () => {
    const route = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 50 },
      { x: 106, y: 50 },
      { x: 106, y: 120 },
      { x: 300, y: 120 },
    ]
    // A box right of x = 101 between y = 0 and 40 stops the first vertical moving onto x = 106.
    const blocker = box(1, 140, 20, 76, 36)
    expect(straighten(route, [blocker])).toEqual([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 120 },
      { x: 300, y: 120 },
    ])
  })

  it('grows a jog it can’t take out to JOG, so it reads as a step', () => {
    // Leaving at y = 0 and running at y = 3 below a box: the run can't rise onto y = 0 through the box.
    const route = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 3 },
      { x: 500, y: 3 },
      { x: 500, y: -60 },
      { x: 540, y: -60 },
    ]
    const blocker = box(1, 300, -30, 100, 60)
    const out = straighten(route, [blocker])
    expect(isClear(out, [blocker])).toBe(true)
    for (let k = 1; k + 2 < out.length; k++) expect(length(out[k], out[k + 1])).toBeGreaterThanOrEqual(JOG)
    expect(out[0]).toEqual(route[0])
    expect(out[out.length - 1]).toEqual(route[route.length - 1])
  })

  it('lengthens a last segment shorter than ARRIVAL by moving the vertical before it back', () => {
    const route = [
      { x: 0, y: 0 },
      { x: 288, y: 0 },
      { x: 288, y: 80 },
      { x: 300, y: 80 },
    ]
    expect(straighten(route, [])).toEqual([
      { x: 0, y: 0 },
      { x: 300 - ARRIVAL, y: 0 },
      { x: 300 - ARRIVAL, y: 80 },
      { x: 300, y: 80 },
    ])
  })

  it('never moves the ends, and leaves a jog at an end as it is', () => {
    const route = [
      { x: 0, y: 0 },
      { x: 150, y: 0 },
      { x: 150, y: 4 },
      { x: 300, y: 4 },
    ]
    expect(straighten(route, [])).toEqual(route)
  })
})

describe('parallelLane', () => {
  it('forks a straight route FAN from its source onto a lane and steps back FAN before its target', () => {
    const base = [
      { x: 0, y: 0 },
      { x: 400, y: 0 },
    ]
    expect(parallelLane(base, 32, [])).toEqual([
      { x: 0, y: 0 },
      { x: FAN, y: 0 },
      { x: FAN, y: 32 },
      { x: 400 - FAN, y: 32 },
      { x: 400 - FAN, y: 0 },
      { x: 400, y: 0 },
    ])
  })

  it('moves the last run of a turning route to the lane, keeping the turn', () => {
    const base = [
      { x: 0, y: 0 },
      { x: 40, y: 0 },
      { x: 40, y: 200 },
      { x: 400, y: 200 },
    ]
    expect(parallelLane(base, -32, [])).toEqual([
      { x: 0, y: 0 },
      { x: 40, y: 0 },
      { x: 40, y: 168 },
      { x: 400 - FAN, y: 168 },
      { x: 400 - FAN, y: 200 },
      { x: 400, y: 200 },
    ])
  })

  it('gives no lane when the run is too short, the offset is zero, or a box is in the way', () => {
    const short = [
      { x: 0, y: 0 },
      { x: 2 * FAN + 4, y: 0 },
    ]
    expect(parallelLane(short, 32, [])).toBeNull()
    const base = [
      { x: 0, y: 0 },
      { x: 400, y: 0 },
    ]
    expect(parallelLane(base, 0, [])).toBeNull()
    expect(parallelLane(base, 32, [box(1, 200, 40, 100, 30)])).toBeNull()
  })
})

describe('routeAround: searched routes', () => {
  it('turns a fanning route next to its source rather than running along the line first', () => {
    // A box straddles the source's line and the target is level with it beyond: the search could turn anywhere
    // before the box; a fanning route turns FAN from the source.
    const blocker = box(1, 300, 0, 100, 60)
    const route = routeAround({ x: 0, y: 0 }, { x: 600, y: 0 }, [blocker], 'source')
    expect(isClear(route, [blocker])).toBe(true)
    expect(route[1]).toEqual({ x: FAN, y: 0 })
  })

  it('keeps a searched run clear of boxes by room for a label where there is room', () => {
    const blocker = box(1, 300, 0, 100, 60)
    const route = routeAround({ x: 0, y: 0 }, { x: 600, y: 0 }, [blocker], 'source')
    const run = route.find((p, i) => i > 0 && p.y !== 0 && route[i + 1]?.y === p.y)
    expect(run).toBeDefined()
    expect(Math.abs(run!.y) - 30).toBeGreaterThanOrEqual(10)
  })
})
