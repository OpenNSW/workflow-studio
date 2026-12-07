import { describe, expect, it } from 'vitest'
import type { NodeBox, Point } from '@/canvas/graph/layout'
import { isClear, routeAround, searchRoute, simplify } from '@/canvas/graph/orthogonal'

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
