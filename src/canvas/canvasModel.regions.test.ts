import { describe, expect, it } from 'vitest'
import type { WorkflowDefinition } from '@/domain/artifacts/types'
import { findRegions } from '@/domain/workflowRegions'
import { buildWorkflowGraph } from '@/canvas/graph/workflowGraph'
import { layoutWorkflow } from '@/canvas/graph/layout'
import { pathThrough } from '@/canvas/graph/paths'
import { toFlowEdges, toFlowNodes } from '@/canvas/canvasModel'

const definition: WorkflowDefinition = {
  id: 'w',
  nodes: [
    { id: 'start', type: 'START' },
    { id: 'fan', type: 'GATEWAY', gateway_type: 'BATCH_SPLIT' },
    { id: 'work', type: 'TASK', task_template_id: 'tt' },
    { id: 'merge', type: 'GATEWAY', gateway_type: 'BATCH_JOIN', batch_join: { gateway_node_id: 'fan' } },
    { id: 'end', type: 'END' },
    { id: 'side', type: 'TASK' },
  ],
  edges: [
    { id: 'e0', source_id: 'start', target_id: 'fan' },
    { id: 'e1', source_id: 'fan', target_id: 'work' },
    { id: 'e2', source_id: 'work', target_id: 'merge', condition: "x == 'y'" },
    { id: 'e3', source_id: 'merge', target_id: 'end' },
    { id: 'e4', source_id: 'start', target_id: 'side' },
  ],
}
const graph = buildWorkflowGraph(definition)
const collapsed = layoutWorkflow(graph, new Map(), { regions: findRegions(definition), collapsed: new Set([1]) })
const plain = layoutWorkflow(graph)
const options = { selection: null, focus: null }

/** A DOM attribute a flow node carries, such as `data-path`. */
const attr = (n: { domAttributes?: unknown }, name: string): unknown =>
  (n.domAttributes as Record<string, unknown> | undefined)?.[name]

describe('toFlowNodes with a collapsed region', () => {
  const nodes = toFlowNodes(graph, collapsed, {
    ...options,
    regions: new Map([[1, { name: 'Per item', tasks: 1, gateways: 2 }]]),
  })
  const region = nodes.find((n) => n.id === 'r1')

  it('draws the region once, with its label, and no node that it hides', () => {
    expect(nodes.map((n) => n.id).sort()).toEqual(['n0', 'n4', 'n5', 'r1'])
    expect(region).toMatchObject({
      type: 'region',
      ariaLabel: 'region Per item',
      draggable: false,
      connectable: false,
      deletable: false,
      data: { name: 'Per item', tasks: 1, gateways: 2 },
      domAttributes: { 'data-region': 'fan', 'aria-expanded': false, tabIndex: -1 },
    })
    expect(region?.domAttributes).not.toHaveProperty('data-x')
  })

  it('falls back to the split’s label when no label is given', () => {
    const bare = toFlowNodes(graph, collapsed, options).find((n) => n.id === 'r1')
    expect(bare?.data).toMatchObject({ name: 'fan', tasks: 0, gateways: 0 })
  })

  it('selects the box for a selected hidden node, and puts the tab stop on it for a hidden focus', () => {
    const picked = toFlowNodes(graph, collapsed, {
      selection: { element: 'node', index: 2, id: 'work' },
      focus: { element: 'node', index: 2, id: 'work' },
    })
    expect(picked.find((n) => n.id === 'r1')).toMatchObject({ selected: true, domAttributes: { tabIndex: 0 } })
    expect(picked.filter((n) => n.selected)).toHaveLength(1)
  })
})

describe('toFlowEdges with a collapsed region', () => {
  const edges = toFlowEdges(graph, collapsed, options)

  it('ends the edges that cross the border at the box and leaves out those inside it', () => {
    expect(edges.map((e) => [e.id, e.source, e.target])).toEqual([
      ['e0', 'n0', 'r1'],
      ['e3', 'r1', 'n4'],
      ['e4', 'n0', 'n5'],
    ])
    expect(edges[0].domAttributes).toMatchObject({ 'data-source': 'start', 'data-target': 'fan' })
  })
})

describe('path marks', () => {
  const path = pathThrough(graph, { element: 'node', index: 5, id: 'side' })

  it('marks every node, region box and edge on or off while a path is shown, and none without one', () => {
    const marked = toFlowNodes(graph, plain, { ...options, path })
    expect(marked.map((n) => attr(n, 'data-path'))).toEqual(['on', 'off', 'off', 'off', 'off', 'on'])
    expect(marked.find((n) => n.id === 'n1')?.style).toEqual({ opacity: 0.3 })
    expect(marked.find((n) => n.id === 'n5')?.style).toBeUndefined()
    const lines = toFlowEdges(graph, plain, { ...options, path })
    expect(lines.map((e) => e.data?.path)).toEqual(['off', 'off', 'off', 'off', 'on'])
    expect(toFlowNodes(graph, plain, options).some((n) => attr(n, 'data-path') !== undefined)).toBe(false)
  })

  it('marks a region box on when something inside it is on the path', () => {
    const through = pathThrough(graph, { element: 'node', index: 2, id: 'work' })
    const nodes = toFlowNodes(graph, collapsed, { ...options, path: through })
    expect(
      attr(
        nodes.find((n) => n.id === 'r1')!,
        'data-path',
      ),
    ).toBe('on')
    expect(
      attr(
        nodes.find((n) => n.id === 'n5')!,
        'data-path',
      ),
    ).toBe('off')
  })
})

describe('edge data', () => {
  it('carries the order count of the source’s out-edges and the source → target tooltip', () => {
    const edges = toFlowEdges(graph, plain, options)
    expect(edges[0].data).toMatchObject({ orderOf: 2, title: 'start → fan', path: null })
    expect(edges[2].data?.condition).toBe("x == 'y'")
  })
})
