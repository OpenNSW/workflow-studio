import { describe, expect, it } from 'vitest'
import type { WorkflowDefinition } from '@/domain/artifacts/types'
import { buildWorkflowGraph } from '@/canvas/graph/workflowGraph'
import { layoutWorkflow } from '@/canvas/graph/layout'
import { canvasColorMode, toFlowEdges, toFlowNodes } from '@/canvas/canvasModel'

const definition: WorkflowDefinition = {
  id: 'w',
  nodes: [
    { id: 'start', type: 'START' },
    { id: 'g', type: 'GATEWAY', gateway_type: 'EXCLUSIVE_SPLIT' },
    { id: 't', type: 'TASK', task_template_id: 'tt' },
    { id: 'x', type: 'WAIT' },
  ],
  edges: [
    { id: 'e0', source_id: 'start', target_id: 'g' },
    { id: 'e1', source_id: 'g', target_id: 't', condition: 'a == 1' },
    { id: 'e2', source_id: 'g', target_id: 'x' },
    { id: 'bad', source_id: 'g', target_id: 'nowhere' },
  ],
}
const graph = buildWorkflowGraph(definition)
const layout = layoutWorkflow(
  graph,
  new Map([
    ['start', { x: 0, y: 0 }],
    ['g', { x: 300, y: 0 }],
  ]),
)

describe('toFlowNodes', () => {
  const nodes = toFlowNodes(graph, layout, {
    selection: { element: 'node', index: 2, id: 't' },
    focus: { element: 'node', index: 1, id: 'g' },
  })

  it('places each node by its top-left corner and carries its centre', () => {
    const start = nodes[0]
    expect(start.id).toBe('n0')
    expect(start.position).toEqual({ x: -60, y: -24 })
    expect(start.width).toBe(120)
    expect(start.domAttributes).toMatchObject({ 'data-x': 0, 'data-y': 0 })
    expect(start.ariaLabel).toBe('START start')
  })

  it('puts only the focused element in the tab order and marks the selected one', () => {
    expect(nodes.map((n) => n.domAttributes?.tabIndex)).toEqual([-1, 0, -1, -1])
    expect(nodes.map((n) => n.selected)).toEqual([false, false, true, false])
  })

  it('describes each kind’s detail line', () => {
    expect(nodes.map((n) => n.data.detail)).toEqual([null, 'EXCLUSIVE_SPLIT', 'tt', 'unknown type WAIT'])
  })
})

describe('toFlowEdges', () => {
  const edges = toFlowEdges(graph, layout, { selection: { element: 'edge', index: 1, id: 'e1' }, focus: null })

  it('draws only edges with both ends, keyed by file index, with the raw ends as attributes', () => {
    expect(edges.map((e) => e.id)).toEqual(['e0', 'e1', 'e2'].map((_, i) => `e${i}`))
    expect(edges[1].source).toBe('n1')
    expect(edges[1].target).toBe('n2')
    expect(edges[1].domAttributes).toMatchObject({ 'data-source': 'g', 'data-target': 't' })
    expect(edges[1].ariaLabel).toBe('edge e1')
  })

  it('carries the order, the condition and a tooltip', () => {
    expect(edges[1].data?.order).toBe(1)
    expect(edges[1].data?.condition).toBe('a == 1')
    expect(edges[1].data?.title).toBe('g → t')
    expect(edges[2].data?.title).toBe('g → x')
    expect(edges[0].data?.order).toBeNull()
    expect(edges.map((e) => e.selected)).toEqual([false, true, false])
  })

  it('leaves every edge out of the tab order when nothing has focus', () => {
    expect(edges.map((e) => e.domAttributes?.tabIndex)).toEqual([-1, -1, -1])
  })
})

describe('class names and colour mode', () => {
  it('puts the given class on every node and edge, and none by default', () => {
    const none = { selection: null, focus: null }
    expect(toFlowNodes(graph, layout, { ...none, className: 'nopan' }).every((n) => n.className === 'nopan')).toBe(true)
    expect(toFlowEdges(graph, layout, { ...none, className: 'nopan' }).every((e) => e.className === 'nopan')).toBe(true)
    expect(toFlowNodes(graph, layout, none).every((n) => n.className === undefined)).toBe(true)
  })

  it('maps a Radix appearance to a React Flow colour mode', () => {
    expect(canvasColorMode('dark', false)).toBe('dark')
    expect(canvasColorMode('light', true)).toBe('light')
    expect(canvasColorMode('inherit', true)).toBe('dark')
    expect(canvasColorMode('inherit', false)).toBe('light')
  })
})
