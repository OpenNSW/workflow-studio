import { describe, expect, it } from 'vitest'
import type { WorkflowDefinition } from '@/domain/artifacts/types'
import { buildWorkflowGraph } from '@/canvas/graph/workflowGraph'
import { layoutWorkflow } from '@/canvas/graph/layout'
import { canvasColorMode, ghostKey, markerDescriptionId, toFlowEdges, toFlowNodes } from '@/canvas/canvasModel'
import type { CanvasMarker } from '@/canvas/graph/markers'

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
  const all = toFlowNodes(graph, layout, {
    selection: { element: 'node', index: 2, id: 't' },
    focus: { element: 'node', index: 1, id: 'g' },
  })
  const nodes = all.filter((n) => n.type !== 'ghost')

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

  it('draws a stand-in for the node a dangling edge names, outside the tab order and without a centre', () => {
    const ghosts = all.filter((n) => n.type === 'ghost')
    expect(ghosts).toHaveLength(1)
    expect(ghosts[0]).toMatchObject({
      id: ghostKey(3),
      draggable: false,
      connectable: false,
      selectable: false,
      ariaLabel: 'missing node nowhere',
      data: { missingId: 'nowhere', facing: 'left' },
    })
    expect(ghosts[0].domAttributes).toEqual({ tabIndex: -1, 'data-missing-node': 'nowhere' })
  })

  it('gives a node with a marker its description and severity, and none without', () => {
    const marker: CanvasMarker = { severity: 'error', errors: 1, warnings: 0, description: 'broken' }
    const marked = toFlowNodes(graph, layout, { selection: null, focus: null, markers: new Map([['n2', marker]]) })
    expect(marked[2].domAttributes).toMatchObject({
      'aria-describedby': markerDescriptionId('n2'),
      'data-problem': 'error',
    })
    expect(marked[2].data).toMatchObject({ marker })
    expect(marked[1].domAttributes).not.toHaveProperty('aria-describedby')
    expect(marked[1].data).toMatchObject({ marker: null })
  })

  it('describes each kind’s detail line', () => {
    expect(nodes.map((n) => n.data.detail)).toEqual([null, 'EXCLUSIVE_SPLIT', 'tt', 'unknown type WAIT'])
  })
})

describe('toFlowEdges', () => {
  const edges = toFlowEdges(graph, layout, { selection: { element: 'edge', index: 1, id: 'e1' }, focus: null })

  it('draws only edges with both ends, keyed by file index, with the raw ends as attributes', () => {
    expect(edges.map((e) => e.id)).toEqual(['e0', 'e1', 'e2', 'e3'])
    expect(edges[1].source).toBe('n1')
    expect(edges[1].target).toBe('n2')
    expect(edges[1].domAttributes).toMatchObject({ 'data-source': 'g', 'data-target': 't' })
    expect(edges[1].ariaLabel).toBe('edge e1')
  })

  it('draws a dangling edge between its anchor and the stand-in, with no source or target attributes', () => {
    const dangling = edges[3]
    expect(dangling.source).toBe('n1')
    expect(dangling.target).toBe(ghostKey(3))
    expect(dangling.ariaLabel).toBe('edge bad')
    expect(dangling.data?.dangling).toBe(true)
    expect(dangling.domAttributes).toMatchObject({ 'data-dangling-end': 'target', 'data-anchor': 'g' })
    expect(dangling.domAttributes).not.toHaveProperty('data-source')
    expect(dangling.domAttributes).not.toHaveProperty('data-target')
  })

  it('carries the order, the condition and a tooltip', () => {
    expect(edges[1].data?.order).toBe(1)
    expect(edges[1].data?.condition).toBe('a == 1')
    expect(edges[1].data?.title).toBe('g → t')
    expect(edges[2].data?.title).toBe('g → x')
    expect(edges[0].data?.order).toBeNull()
    expect(edges.map((e) => e.selected)).toEqual([false, true, false, false])
  })

  it('leaves every edge out of the tab order when nothing has focus', () => {
    expect(edges.map((e) => e.domAttributes?.tabIndex)).toEqual([-1, -1, -1, -1])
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
