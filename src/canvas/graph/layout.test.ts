import { describe, expect, it } from 'vitest'
import type { WorkflowDefinition } from '@/domain/artifacts/types'
import type { NodePosition } from '@/domain/editorMeta'
import { buildWorkflowGraph, type WorkflowGraph } from '@/canvas/graph/workflowGraph'
import {
  fitZoom,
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

function crossings(graph: WorkflowGraph, layout: WorkflowLayout): string[] {
  const found: string[] = []
  for (const e of graph.edges) {
    const points = layout.routes.get(e.index)?.points ?? []
    for (const box of layout.boxes) {
      if (box.index === e.source || box.index === e.target) continue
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

  it('opens a flow too large to read at the low-detail zoom with START at the left', () => {
    const view = openingViewport(graph, placed(20000), { width: 1000, height: 600 })
    expect(view?.zoom).toBe(0.35)
    expect(view?.x).toBeCloseTo(40 + 60 * 0.35, 5)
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
