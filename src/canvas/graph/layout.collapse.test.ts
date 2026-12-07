import { describe, expect, it } from 'vitest'
import type { WorkflowDefinition, WorkflowEdge, WorkflowNode } from '@/domain/artifacts/types'
import { findRegions } from '@/domain/workflowRegions'
import { buildWorkflowGraph } from '@/canvas/graph/workflowGraph'
import {
  READABLE_ZOOM,
  layoutOrFallback,
  layoutWorkflow,
  openingViewport,
  readableFitViewport,
} from '@/canvas/graph/layout'

const node = (id: string, type: string, extra: Partial<WorkflowNode> = {}): WorkflowNode => ({ id, type, ...extra })
const edge = (id: string, source_id: string, target_id: string): WorkflowEdge => ({ id, source_id, target_id })

/** start → s1 → (a, b) → j1 → s2 → c → j2 → end, with s1…j1 and s2…j2 two regions. */
const definition: WorkflowDefinition = {
  id: 'w',
  nodes: [
    node('start', 'START'),
    node('s1', 'GATEWAY', { gateway_type: 'BATCH_SPLIT' }),
    node('a', 'TASK'),
    node('b', 'TASK'),
    node('j1', 'GATEWAY', { gateway_type: 'BATCH_JOIN', batch_join: { gateway_node_id: 's1' } }),
    node('s2', 'GATEWAY', { gateway_type: 'BATCH_SPLIT' }),
    node('c', 'TASK'),
    node('j2', 'GATEWAY', { gateway_type: 'BATCH_JOIN', batch_join: { gateway_node_id: 's2' } }),
    node('end', 'END'),
  ],
  edges: [
    edge('e0', 'start', 's1'),
    edge('e1', 's1', 'a'),
    edge('e2', 's1', 'b'),
    edge('e3', 'a', 'j1'),
    edge('e4', 'b', 'j1'),
    edge('e5', 'j1', 's2'),
    edge('e6', 's2', 'c'),
    edge('e7', 'c', 'j2'),
    edge('e8', 'j2', 'end'),
  ],
}
const graph = buildWorkflowGraph(definition)
const regions = findRegions(definition)

describe('layoutWorkflow with a collapse', () => {
  it('draws a box for each collapsed region and ignores a collapsed split that starts no region', () => {
    const layout = layoutWorkflow(graph, new Map(), { regions, collapsed: new Set([1, 5, 2]) })
    expect(layout.regionBoxes.map((b) => b.split)).toEqual([1, 5])
    expect([...layout.hidden].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7])
    expect(layout.boxes.map((b) => b.id)).toEqual(['start', 'end'])
  })

  it('draws the edges that cross a region’s border to its box and drops those inside it', () => {
    const layout = layoutWorkflow(graph, new Map(), { regions, collapsed: new Set([1]) })
    expect([...layout.routes.keys()].sort()).toEqual([0, 5, 6, 7, 8])
    const box = layout.regionBoxes[0]
    const first = layout.routes.get(0)!
    expect(first.points.at(-1)!.x).toBeCloseTo(box.x - box.width / 2, 5)
    expect(first.points.at(-1)!.y).toBeCloseTo(box.y, 5)
  })

  it('lays out freshly, so a stored centre is ignored while a region is collapsed', () => {
    const stored = new Map([['start', { x: 5000, y: 5000 }]])
    expect(layoutWorkflow(graph, stored).byIndex.get(0)?.x).toBe(5000)
    expect(layoutWorkflow(graph, stored, { regions, collapsed: new Set([1]) }).byIndex.get(0)?.x).not.toBe(5000)
  })

  it('is the plain layout for a collapse with nothing effective', () => {
    const layout = layoutWorkflow(graph, new Map(), { regions, collapsed: new Set([0]) })
    expect(layout.collapsedView).toBe(false)
    expect(layout.boxes).toEqual(layoutWorkflow(graph).boxes)
  })
})

describe('layoutOrFallback', () => {
  it('reports no failure when the layout works', () => {
    expect(layoutOrFallback(graph, new Map()).failure).toBeNull()
  })
})

describe('readableFitViewport and openingViewport', () => {
  const wide = layoutWorkflow(graph, new Map(graph.nodes.map((n, i) => [n.id, { x: i * 3000, y: 0 }])))

  it('fits the whole flow when that is readable', () => {
    const plain = layoutWorkflow(graph)
    const view = readableFitViewport(graph, plain, { width: 4000, height: 2000 })!
    expect(view.zoom).toBe(1)
  })

  it('never goes under the readable zoom, with START on the left', () => {
    const view = readableFitViewport(graph, wide, { width: 600, height: 700 })!
    expect(view.zoom).toBeGreaterThanOrEqual(READABLE_ZOOM)
    const start = wide.byIndex.get(0)!
    expect((start.x - start.width / 2) * view.zoom + view.x).toBeCloseTo(40, 5)
  })

  it('is null for a container with no area, and falls back to the middle for a layout with no drawn nodes', () => {
    expect(readableFitViewport(graph, wide, { width: 0, height: 0 })).toBeNull()
    const empty = buildWorkflowGraph({ id: 'e', nodes: [], edges: [] })
    expect(openingViewport(empty, layoutWorkflow(empty), { width: 100, height: 100 })?.zoom).toBe(1)
  })
})
