import { describe, expect, it } from 'vitest'
import type { WorkflowDefinition } from '@/domain/artifacts/types'
import type { NodePosition } from '@/domain/editorMeta'
import { buildWorkflowGraph, type WorkflowGraph } from '@/canvas/graph/workflowGraph'
import {
  fitViewport,
  fitZoom,
  labelShape,
  layoutWorkflow,
  nodeSize,
  openingViewport,
  type NodeBox,
  type WorkflowLayout,
} from '@/canvas/graph/layout'
import { loadFixture, workflowDefinition } from '@/test/acceptance/canvasApp'

function crossesInterior(p: { x: number; y: number }, q: { x: number; y: number }, b: NodeBox): boolean {
  return (
    Math.max(p.x, q.x) > b.x - b.width / 2 + 1 &&
    Math.min(p.x, q.x) < b.x + b.width / 2 - 1 &&
    Math.max(p.y, q.y) > b.y - b.height / 2 + 1 &&
    Math.min(p.y, q.y) < b.y + b.height / 2 - 1
  )
}

/** Every edge whose route passes through a node box, its own end boxes included. */
function crossings(graph: WorkflowGraph, layout: WorkflowLayout): string[] {
  const found: string[] = []
  for (const e of graph.edges) {
    const points = layout.routes.get(e.index)?.points ?? []
    for (const box of layout.boxes) {
      for (let i = 0; i + 1 < points.length; i++) {
        if (crossesInterior(points[i], points[i + 1], box)) {
          found.push(`${e.id} crosses ${box.id}`)
          break
        }
      }
    }
  }
  return found
}

describe('routes cross no node box other than their own ends', () => {
  for (const id of ['npqs-export-phytosanitary-reg', 'sltb-blendsheet-approval']) {
    it(`${id}, placed automatically`, async () => {
      const { workspace } = await loadFixture('workspace-tnsw-macros')
      const graph = buildWorkflowGraph(workflowDefinition(workspace, 'tnsw', id))
      const layout = layoutWorkflow(graph)
      expect(layout.routes.size).toBe(graph.edges.length)
      expect(crossings(graph, layout)).toEqual([])
    })
  }

  it('a stored layout that puts a node in an edge’s way gets a detour', () => {
    const definition: WorkflowDefinition = {
      id: 'w',
      nodes: [
        { id: 'a', type: 'TASK', task_template_id: 't' },
        { id: 'b', type: 'TASK', task_template_id: 't' },
        { id: 'c', type: 'TASK', task_template_id: 't' },
      ],
      edges: [{ id: 'ac', source_id: 'a', target_id: 'c' }],
    }
    const stored = new Map<string, NodePosition>([
      ['a', { x: 0, y: 0 }],
      ['b', { x: 400, y: 0 }],
      ['c', { x: 800, y: 0 }],
    ])
    const graph = buildWorkflowGraph(definition)
    const layout = layoutWorkflow(graph, stored)
    expect(crossings(graph, layout)).toEqual([])
    const route = layout.routes.get(0)
    expect(route?.kind).toBe('direct')
    expect(route?.points.length).toBeGreaterThan(4)
    expect(route?.points[0]).toEqual({ x: 120, y: 0 })
    expect(route?.points[route.points.length - 1]).toEqual({ x: 680, y: 0 })
  })
})

describe('loops in stored layouts', () => {
  const task = (id: string) => ({ id, type: 'TASK', task_template_id: 't' })
  const loop = (stored: [string, number, number][], edges: [string, string][]) => {
    const graph = buildWorkflowGraph({
      id: 'w',
      nodes: [...new Set(stored.map(([id]) => id))].map(task),
      edges: edges.map(([source, target], i) => ({ id: `e${i}`, source_id: source, target_id: target })),
    })
    const layout = layoutWorkflow(graph, new Map(stored.map(([id, x, y]) => [id, { x, y }])))
    return { graph, layout }
  }

  it('detours a loop whose source-side leg would pass through a box below and to the right', () => {
    const { graph, layout } = loop(
      [
        ['a', 0, 0],
        ['b', 400, 0],
        ['c', 430, 150],
      ],
      [
        ['a', 'b'],
        ['b', 'a'],
      ],
    )
    expect(layout.routes.get(1)?.kind).toBe('back')
    expect(crossings(graph, layout)).toEqual([])
  })

  it('detours a loop whose target-side leg would pass through a box', () => {
    const { graph, layout } = loop(
      [
        ['a', 400, 0],
        ['b', 800, 0],
        ['c', 230, 150],
      ],
      [['b', 'a']],
    )
    expect(layout.routes.get(0)?.kind).toBe('back')
    expect(crossings(graph, layout)).toEqual([])
  })

  it('keeps the plain loop shape when nothing is in its way', () => {
    const { layout } = loop(
      [
        ['a', 0, 0],
        ['b', 400, 0],
      ],
      [['b', 'a']],
    )
    expect(layout.routes.get(0)?.points).toHaveLength(6)
  })

  it('keeps every route clear of every box for random stored layouts with loops', () => {
    for (let seed = 1; seed <= 80; seed++) {
      let state = seed
      const next = () => {
        state = (state * 1664525 + 1013904223) % 4294967296
        return state / 4294967296
      }
      const stored: [string, number, number][] = []
      for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 4; col++) {
          if (next() < 0.3) continue
          stored.push([`n${stored.length}`, col * 400 + next() * 120, row * 240 + next() * 100])
        }
      }
      if (stored.length < 3) continue
      const edges: [string, string][] = []
      for (let i = 0; i < 8; i++)
        edges.push([stored[Math.floor(next() * stored.length)][0], stored[Math.floor(next() * stored.length)][0]])
      const { graph, layout } = loop(
        stored.map(([id, x, y]) => [id, Math.round(x), Math.round(y)]),
        edges,
      )
      expect(crossings(graph, layout), `seed ${seed}`).toEqual([])
    }
  })

  it('detours a loop whose source has a neighbour closer than the loop stub', () => {
    const { graph, layout } = loop(
      [
        ['t', -400, 0],
        ['a', 0, 0],
        ['x', 260, 0],
      ],
      [['a', 't']],
    )
    expect(layout.routes.get(0)?.kind).toBe('back')
    expect(crossings(graph, layout)).toEqual([])
  })

  it('detours a loop whose target has a neighbour closer than the loop stub', () => {
    const { graph, layout } = loop(
      [
        ['t', 0, 0],
        ['n', -260, 0],
        ['a', 400, 0],
      ],
      [['a', 't']],
    )
    expect(crossings(graph, layout)).toEqual([])
  })

  it('keeps every route clear of every box when neighbours are 12 to 23 px apart', () => {
    for (let seed = 1; seed <= 80; seed++) {
      let state = seed * 7919
      const next = () => {
        state = (state * 1664525 + 1013904223) % 4294967296
        return state / 4294967296
      }
      const gap = 12 + Math.floor(next() * 12)
      const stored: [string, number, number][] = []
      for (let row = 0; row < 4; row++) {
        for (let col = 0; col < 5; col++) {
          if (next() < 0.2) continue
          stored.push([`n${stored.length}`, col * (240 + gap), row * (72 + gap)])
        }
      }
      if (stored.length < 3) continue
      const pick = () => stored[Math.floor(next() * stored.length)][0]
      const edges: [string, string][] = []
      for (let i = 0; i < 12; i++) edges.push([pick(), pick()])
      const { graph, layout } = loop(stored, edges)
      expect(crossings(graph, layout), `seed ${seed}, gap ${gap}`).toEqual([])
    }
  })

  it('routes two touching nodes at the same height, whose handles coincide, as a two-point route', () => {
    const { layout } = loop(
      [
        ['a', 0, 0],
        ['b', 240, 0],
      ],
      [['a', 'b']],
    )
    const route = layout.routes.get(0)
    expect(route?.points).toHaveLength(2)
    expect(route?.points[0]).toEqual(route?.points[1])
    expect(Number.isFinite(route?.label.x)).toBe(true)
  })

  it('never throws, and gives every edge a finite route of two or more points, for random stored layouts with touching and overlapping boxes', () => {
    for (let seed = 1; seed <= 150; seed++) {
      let state = seed * 104729
      const next = () => {
        state = (state * 1664525 + 1013904223) % 4294967296
        return state / 4294967296
      }
      const stored: [string, number, number][] = []
      const count = 2 + Math.floor(next() * 7)
      for (let i = 0; i < count; i++) stored.push([`n${i}`, Math.floor(next() * 7) * 120, Math.floor(next() * 4) * 36])
      const edges: [string, string][] = []
      for (let i = 0; i < 10; i++) edges.push([`n${Math.floor(next() * count)}`, `n${Math.floor(next() * count)}`])
      const { graph, layout } = loop(stored, edges)
      for (const e of graph.edges) {
        const route = layout.routes.get(e.index)
        expect(route, `seed ${seed}`).toBeDefined()
        expect(route?.points.length, `seed ${seed}`).toBeGreaterThanOrEqual(2)
        for (const p of [...(route?.points ?? []), route?.label ?? { x: Number.NaN, y: 0 }]) {
          expect(Number.isFinite(p.x) && Number.isFinite(p.y), `seed ${seed}`).toBe(true)
        }
      }
    }
  })

  it('counts loops and labels in the bounds', () => {
    const { layout } = loop(
      [
        ['a', 0, 0],
        ['b', 400, 0],
      ],
      [['b', 'a']],
    )
    const lowest = Math.max(...(layout.routes.get(0)?.points ?? []).map((p) => p.y))
    expect(lowest).toBeGreaterThan(36)
    expect(layout.bounds.maxY).toBeGreaterThanOrEqual(lowest)
  })
})

describe('layoutWorkflow', () => {
  const chain: WorkflowDefinition = {
    id: 'w',
    nodes: [
      { id: 'a', type: 'START' },
      { id: 'b', type: 'END' },
    ],
    edges: [{ id: 'e', source_id: 'a', target_id: 'b' }],
  }

  it('takes stored centres exactly and places the others around them without overlap', () => {
    const layout = layoutWorkflow(buildWorkflowGraph(chain), new Map([['a', { x: 500, y: 500 }]]))
    const [a, b] = layout.boxes
    expect([a.placed, a.x, a.y]).toEqual(['stored', 500, 500])
    expect(b.placed).toBe('auto')
    expect(Math.abs(a.x - b.x) * 2 >= a.width + b.width || Math.abs(a.y - b.y) * 2 >= a.height + b.height).toBe(true)
  })

  it('moves an automatically placed node down off a stored box', () => {
    const graph = buildWorkflowGraph(chain)
    const auto = layoutWorkflow(graph).boxes[1]
    const layout = layoutWorkflow(graph, new Map([['a', { x: auto.x, y: auto.y }]]))
    expect(layout.boxes[1].y).toBeGreaterThan(auto.y + auto.height / 2)
  })

  it('ignores a stored position that is not finite', () => {
    const layout = layoutWorkflow(buildWorkflowGraph(chain), new Map([['a', { x: Number.NaN, y: 0 }]]))
    expect(layout.boxes[0].placed).toBe('auto')
  })

  it('routes a forward edge from the source’s right handle to the target’s left', () => {
    const layout = layoutWorkflow(buildWorkflowGraph(chain))
    const [a, b] = layout.boxes
    const points = layout.routes.get(0)?.points ?? []
    expect(points[0]).toEqual({ x: a.x + a.width / 2, y: a.y })
    expect(points[points.length - 1]).toEqual({ x: b.x - b.width / 2, y: b.y })
  })

  it('routes a self-loop as a back edge', () => {
    const graph = buildWorkflowGraph({
      id: 'w',
      nodes: [{ id: 'a', type: 'TASK', task_template_id: 't' }],
      edges: [{ id: 'loop', source_id: 'a', target_id: 'a' }],
    })
    expect(layoutWorkflow(graph).routes.get(0)?.kind).toBe('back')
  })

  it('lays out an empty workflow', () => {
    const layout = layoutWorkflow(buildWorkflowGraph({ id: 'w', nodes: [], edges: [] }))
    expect(layout.boxes).toEqual([])
    expect(layout.bounds).toEqual({ minX: 0, minY: 0, maxX: 0, maxY: 0 })
  })

  it('sizes nodes by kind', () => {
    expect(nodeSize('START')).toEqual({ width: 120, height: 48 })
    expect(nodeSize('TASK')).toEqual({ width: 240, height: 72 })
    expect(nodeSize('GATEWAY')).toEqual({ width: 200, height: 64 })
    expect(nodeSize('unknown')).toEqual(nodeSize('TASK'))
  })
})

describe('fitViewport', () => {
  it('centres the whole layout at no more than 100 percent and no less than the minimum zoom', () => {
    const graph = buildWorkflowGraph({ id: 'w', nodes: [{ id: 'a', type: 'START' }], edges: [] })
    const layout = layoutWorkflow(graph, new Map([['a', { x: 0, y: 0 }]]))
    const view = fitViewport(layout, { width: 1000, height: 600 })
    expect(view?.zoom).toBe(1)
    expect(view?.x).toBeCloseTo(500, 5)
    expect(view?.y).toBeCloseTo(300, 5)
    expect(fitViewport(layout, { width: 0, height: 600 })).toBeNull()
    const wide = layoutWorkflow(
      buildWorkflowGraph({
        id: 'w',
        nodes: [
          { id: 'a', type: 'START' },
          { id: 'b', type: 'END' },
        ],
        edges: [],
      }),
      new Map([
        ['a', { x: 0, y: 0 }],
        ['b', { x: 1_000_000, y: 0 }],
      ]),
    )
    expect(fitViewport(wide, { width: 1000, height: 600 })?.zoom).toBe(0.02)
  })
})

describe('fitZoom and openingViewport', () => {
  const graph = buildWorkflowGraph({
    id: 'w',
    nodes: [
      { id: 'a', type: 'START' },
      { id: 'b', type: 'END' },
    ],
    edges: [],
  })
  const placed = (bx: number) =>
    layoutWorkflow(
      graph,
      new Map([
        ['a', { x: 0, y: 0 }],
        ['b', { x: bx, y: 0 }],
      ]),
    )

  it('fits the bounds with padding', () => {
    // Bounds are 1000 wide and 48 high.
    const layout = placed(880)
    expect(fitZoom(layout, { width: 1100, height: 600 }, 0.05)).toBeCloseTo(1, 5)
    expect(fitZoom(layout, { width: 550, height: 600 }, 0.05)).toBeCloseTo(0.5, 5)
  })

  it('gives 1 for a layout without area', () => {
    const empty = layoutWorkflow(buildWorkflowGraph({ id: 'w', nodes: [], edges: [] }))
    expect(fitZoom(empty, { width: 10, height: 10 })).toBe(1)
  })

  it('opens a small flow at no more than 100 percent, centred', () => {
    const layout = placed(200)
    const view = openingViewport(graph, layout, { width: 2000, height: 1000 })
    expect(view?.zoom).toBe(1)
    const { minX, maxX } = layout.bounds
    expect(((minX + maxX) / 2) * (view?.zoom ?? 0) + (view?.x ?? 0)).toBeCloseTo(1000, 5)
  })

  it('opens a flow too large to read at the readable zoom with START at the left', () => {
    const view = openingViewport(graph, placed(20000), { width: 1000, height: 600 })
    expect(view?.zoom).toBe(0.75)
    expect(view?.x).toBeCloseTo(40 + 60 * 0.75, 5)
    expect(view?.y).toBeCloseTo(300, 5)
  })

  it('gives null for a container without area and a centred view for an empty graph', () => {
    const empty = buildWorkflowGraph({ id: 'w', nodes: [], edges: [] })
    expect(openingViewport(empty, layoutWorkflow(empty), { width: 0, height: 100 })).toBeNull()
    expect(openingViewport(empty, layoutWorkflow(empty), { width: 100, height: 100 })).toEqual({
      x: 50,
      y: 50,
      zoom: 1,
    })
  })
})

describe('labelShape', () => {
  it('sizes the pill from the condition’s summary and puts the badge left of it', () => {
    const shape = labelShape("x == 'approve'", 2)
    expect(shape?.text).toBe('approve')
    expect(shape?.pillWidth).toBeCloseTo(7 * 6.4 + 14)
    expect(shape?.badgeX).toBeCloseTo(-(7 * 6.4 + 14) / 2 - 14)
    expect(shape?.reach).toBeCloseTo((7 * 6.4 + 14) / 2 + 24)
  })

  it('draws a condition with no order as the pill alone', () => {
    const shape = labelShape("x != 'v'", null)
    expect(shape?.badgeX).toBeNull()
    expect(shape?.reach).toBeCloseTo((5 * 6.4 + 14) / 2)
  })

  it('centres a lone order badge on the label point', () => {
    expect(labelShape(null, 3)).toEqual({ text: null, pillWidth: 0, badgeX: 0, reach: 10 })
  })

  it('gives no label to an edge with neither a condition nor an order', () => {
    expect(labelShape(null, null)).toBeNull()
  })

  it('keeps a long condition to its shortened summary', () => {
    const shape = labelShape(`x == '${'a'.repeat(100)}'`, null)
    expect(Array.from(shape?.text ?? '').length).toBeLessThanOrEqual(32)
  })
})
