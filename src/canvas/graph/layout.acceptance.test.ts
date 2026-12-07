// Fixtures: test/fixtures/acceptance/workspace-npqs, workspace-npqs-apply and workspace-tnsw-macros (see SOURCES.md in
// each). Workflows are loaded by the real domain over a memory store; the layout runs with no layout file unless a
// case gives stored centres.
import { describe, expect, it } from 'vitest'
import type { WorkflowDefinition } from '@/domain/artifacts/types'
import type { NodePosition } from '@/domain/editorMeta'
import { buildWorkflowGraph, type WorkflowGraph } from '@/canvas/graph/workflowGraph'
import {
  CANVAS_MIN_ZOOM,
  LOW_DETAIL_ZOOM,
  READABLE_ZOOM,
  fitZoom,
  layoutWorkflow,
  openingViewport,
  type NodeBox,
  type Point,
  type WorkflowLayout,
} from '@/canvas/graph/layout'
import { loadFixture, workflowDefinition } from '@/test/acceptance/canvasApp'

async function definitionOf(fixture: string, bundle: string, id: string): Promise<WorkflowDefinition> {
  const { workspace } = await loadFixture(fixture)
  return workflowDefinition(workspace, bundle, id)
}

const sampleDraw = () => definitionOf('workspace-npqs', 'npqs', 'npqs_visual_sample_draw')
const apply = () => definitionOf('workspace-npqs-apply', 'tnsw', 'npqs-apply-phyto-cert')
const npqsMacro = () => definitionOf('workspace-tnsw-macros', 'tnsw', 'npqs-export-phytosanitary-reg')

function positions(layout: WorkflowLayout): [number, string, number, number, number, number][] {
  return layout.boxes.map((b) => [b.index, b.id, b.x, b.y, b.width, b.height])
}

/** Two boxes (centre + size) share interior area. */
function overlaps(a: NodeBox, b: NodeBox): boolean {
  return Math.abs(a.x - b.x) * 2 < a.width + b.width && Math.abs(a.y - b.y) * 2 < a.height + b.height
}

function boxOf(layout: WorkflowLayout, id: string): NodeBox {
  const box = layout.boxes.find((b) => b.id === id)
  expect(box, `box of ${id}`).toBeDefined()
  return box!
}

/** Whether the segment p→q passes through the interior of the box (Liang–Barsky clipping, shrunk by 1 px). */
function segmentCrossesBox(p: Point, q: Point, box: NodeBox): boolean {
  const minX = box.x - box.width / 2 + 1
  const maxX = box.x + box.width / 2 - 1
  const minY = box.y - box.height / 2 + 1
  const maxY = box.y + box.height / 2 - 1
  const dx = q.x - p.x
  const dy = q.y - p.y
  let t0 = 0
  let t1 = 1
  const clip = (pp: number, qq: number): boolean => {
    if (pp === 0) return qq >= 0
    const r = qq / pp
    if (pp < 0) {
      if (r > t1) return false
      if (r > t0) t0 = r
    } else {
      if (r < t0) return false
      if (r < t1) t1 = r
    }
    return true
  }
  return clip(-dx, p.x - minX) && clip(dx, maxX - p.x) && clip(-dy, p.y - minY) && clip(dy, maxY - p.y) && t0 <= t1
}

/** Every (edge index, crossed node id) where a route segment runs through a box other than the edge's own ends. */
function crossings(graph: WorkflowGraph, layout: WorkflowLayout): [number, string][] {
  const out: [number, string][] = []
  for (const e of graph.edges) {
    const route = layout.routes.get(e.index)
    expect(route, `route of edge ${e.id}`).toBeDefined()
    const pts = route!.points
    for (const box of layout.boxes) {
      if (box.index === e.source || box.index === e.target) continue
      for (let i = 0; i + 1 < pts.length; i++) {
        if (segmentCrossesBox(pts[i], pts[i + 1], box)) {
          out.push([e.index, box.id])
          break
        }
      }
    }
  }
  return out
}

describe('AT-5: automatic layout is complete, deterministic and layered', () => {
  for (const [name, load] of [
    ['npqs-apply-phyto-cert', apply],
    ['npqs_visual_sample_draw', sampleDraw],
  ] as const) {
    it(`AT-5: ${name}: two runs give identical, finite, non-overlapping positions for every node`, async () => {
      const definition = await load()
      const first = layoutWorkflow(buildWorkflowGraph(definition))
      const second = layoutWorkflow(buildWorkflowGraph(definition))

      expect(positions(second)).toEqual(positions(first))
      expect(first.boxes.map((b) => b.index).sort((a, b) => a - b)).toEqual(definition.nodes.map((_, i) => i))
      for (const b of first.boxes) {
        expect(b.placed).toBe('auto')
        for (const v of [b.x, b.y, b.width, b.height]) expect(Number.isFinite(v), `${b.id}: ${v}`).toBe(true)
      }
      for (let i = 0; i < first.boxes.length; i++) {
        for (let j = i + 1; j < first.boxes.length; j++) {
          expect(overlaps(first.boxes[i], first.boxes[j]), `${first.boxes[i].id} / ${first.boxes[j].id}`).toBe(false)
        }
      }
    })
  }

  it('AT-5: npqs_visual_sample_draw runs left to right: x(start) < x(review_application) < x(end)', async () => {
    const layout = layoutWorkflow(buildWorkflowGraph(await sampleDraw()))
    const x = (id: string) => boxOf(layout, id).x
    expect(x('start')).toBeLessThan(x('review_application'))
    expect(x('review_application')).toBeLessThan(x('end'))
  })
})

describe('AT-10: the largest real workflow lays out in under 1 s', () => {
  it('AT-10: layoutWorkflow on npqs_workflow.json (80 nodes, 111 edges) finishes in under 1 s', async () => {
    const definition = await npqsMacro()
    expect(definition.nodes).toHaveLength(80)
    expect(definition.edges).toHaveLength(111)
    const started = performance.now()
    const layout = layoutWorkflow(buildWorkflowGraph(definition))
    const elapsed = performance.now() - started
    expect(layout.boxes).toHaveLength(80)
    expect(layout.routes.size).toBe(111)
    expect(elapsed).toBeLessThan(1000)
  })

  it('AT-10: Fit can show the whole of npqs_workflow.json in 1000×600: CANVAS_MIN_ZOOM <= fitZoom', async () => {
    const layout = layoutWorkflow(buildWorkflowGraph(await npqsMacro()))
    const zoom = fitZoom(layout, { width: 1000, height: 600 })
    expect(Number.isFinite(zoom)).toBe(true)
    expect(zoom).toBeGreaterThanOrEqual(CANVAS_MIN_ZOOM)
  })
})

describe('AT-D3: loop routes cross no other node', () => {
  it('AT-D3: npqs-apply-phyto-cert: no route segment crosses a box other than its own ends; e_needs_info goes back', async () => {
    const graph = buildWorkflowGraph(await apply())
    const layout = layoutWorkflow(graph)
    expect(crossings(graph, layout)).toEqual([])

    const back = graph.edges.find((e) => e.id === 'e_needs_info')!
    const route = layout.routes.get(back.index)!
    expect(route.kind).toBe('back')
    const s = boxOf(layout, 'review_gateway')
    const t = boxOf(layout, 'applicant_submission')
    expect(route.points[0]).toEqual({ x: s.x + s.width / 2, y: s.y })
    expect(route.points[route.points.length - 1]).toEqual({ x: t.x - t.width / 2, y: t.y })
  })

  it('AT-D3: a loop over a lower middle node runs below it; overlapping loops get distinct lanes', () => {
    const definition: WorkflowDefinition = {
      id: 'synthetic_loops',
      nodes: [
        { id: 'a', type: 'TASK', task_template_id: 't' },
        { id: 'b', type: 'TASK', task_template_id: 't' },
        { id: 'c', type: 'TASK', task_template_id: 't' },
      ],
      edges: [
        { id: 'ab', source_id: 'a', target_id: 'b' },
        { id: 'bc', source_id: 'b', target_id: 'c' },
        { id: 'ca', source_id: 'c', target_id: 'a', condition: 'x == 1' },
        { id: 'cb', source_id: 'c', target_id: 'b', condition: 'x == 2' },
      ],
    }
    const stored = new Map<string, NodePosition>([
      ['a', { x: 0, y: 0 }],
      ['b', { x: 400, y: 300 }],
      ['c', { x: 800, y: 0 }],
    ])
    const graph = buildWorkflowGraph(definition)
    const layout = layoutWorkflow(graph, stored)
    expect(crossings(graph, layout)).toEqual([])

    const bottomOf = (id: string) => {
      const b = boxOf(layout, id)
      return b.y + b.height / 2
    }
    const lowest = (edgeId: string) => {
      const e = graph.edges.find((x) => x.id === edgeId)!
      const route = layout.routes.get(e.index)!
      expect(route.kind).toBe('back')
      return Math.max(...route.points.map((p) => p.y))
    }
    expect(lowest('ca')).toBeGreaterThan(bottomOf('b'))
    expect(lowest('cb')).toBeGreaterThan(bottomOf('b'))
    expect(lowest('ca')).not.toBe(lowest('cb'))
  })
})

describe('AT-D5: the opening viewport', () => {
  it('AT-D5: npqs_visual_sample_draw opens fitted: readable zoom with the whole flow in view', async () => {
    const graph = buildWorkflowGraph(await sampleDraw())
    const layout = layoutWorkflow(graph)
    const size = { width: 1000, height: 600 }
    const view = openingViewport(graph, layout, size)
    expect(view).not.toBeNull()
    const { x, y, zoom } = view!
    expect(zoom).toBeGreaterThanOrEqual(LOW_DETAIL_ZOOM)
    expect(zoom).toBeLessThanOrEqual(fitZoom(layout, size) + 1e-9)
    const { minX, minY, maxX, maxY } = layout.bounds
    expect(minX * zoom + x).toBeGreaterThanOrEqual(-0.5)
    expect(minY * zoom + y).toBeGreaterThanOrEqual(-0.5)
    expect(maxX * zoom + x).toBeLessThanOrEqual(size.width + 0.5)
    expect(maxY * zoom + y).toBeLessThanOrEqual(size.height + 0.5)
  })

  it('AT-D5: npqs_workflow.json in 1000×600 opens at READABLE_ZOOM with START 40 px from the left, centred vertically', async () => {
    const definition = await npqsMacro()
    const graph = buildWorkflowGraph(definition)
    const layout = layoutWorkflow(graph)
    const size = { width: 1000, height: 600 }
    expect(fitZoom(layout, size)).toBeLessThan(LOW_DETAIL_ZOOM)
    const view = openingViewport(graph, layout, size)
    expect(view).not.toBeNull()
    const { x, y, zoom } = view!
    expect(zoom).toBe(READABLE_ZOOM)

    const startIndex = definition.nodes.findIndex((n) => n.type === 'START')
    const start = layout.byIndex.get(startIndex)!
    const left = (start.x - start.width / 2) * zoom + x
    const right = (start.x + start.width / 2) * zoom + x
    const top = (start.y - start.height / 2) * zoom + y
    const bottom = (start.y + start.height / 2) * zoom + y
    expect(left).toBeCloseTo(40, 0)
    expect(start.y * zoom + y).toBeCloseTo(size.height / 2, 0)
    expect(right).toBeLessThanOrEqual(size.width)
    expect(top).toBeGreaterThanOrEqual(0)
    expect(bottom).toBeLessThanOrEqual(size.height)
  })

  it('AT-D5: a zero-size container gives no opening viewport', async () => {
    const graph = buildWorkflowGraph(await sampleDraw())
    const layout = layoutWorkflow(graph)
    expect(openingViewport(graph, layout, { width: 0, height: 0 })).toBeNull()
  })
})
