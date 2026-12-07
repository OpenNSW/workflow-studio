import { describe, expect, it } from 'vitest'
import type { WorkflowDefinition } from '@/domain/artifacts/types'
import { toFlowEdges } from '@/canvas/canvasModel'
import { layoutWorkflow, mergedLabel, type Collapse } from '@/canvas/graph/layout'
import { rollUpMarkers, type CanvasMarker } from '@/canvas/graph/markers'
import { displayKey } from '@/canvas/graph/selection'
import { buildWorkflowGraph } from '@/canvas/graph/workflowGraph'

/** start → g ⟨a | b | c⟩, where a and b go on to `x` and c to `end`; x → end. The block g…end holds g, a, b, c, x. */
const definition: WorkflowDefinition = {
  id: 'w',
  nodes: [
    { id: 'start', type: 'START' },
    { id: 'g', type: 'GATEWAY', gateway_type: 'EXCLUSIVE_SPLIT' },
    { id: 'a', type: 'TASK' },
    { id: 'b', type: 'TASK' },
    { id: 'c', type: 'TASK' },
    { id: 'x', type: 'TASK' },
    { id: 'end', type: 'END' },
  ],
  edges: [
    { id: 'e0', source_id: 'start', target_id: 'g' },
    { id: 'e1', source_id: 'g', target_id: 'a', condition: "k == 'a'" },
    { id: 'e2', source_id: 'g', target_id: 'b', condition: "k == 'b'" },
    { id: 'e3', source_id: 'g', target_id: 'c', condition: "k == 'c'" },
    { id: 'e4', source_id: 'a', target_id: 'x' },
    { id: 'e5', source_id: 'b', target_id: 'x' },
    { id: 'e6', source_id: 'c', target_id: 'end' },
    { id: 'e7', source_id: 'x', target_id: 'end' },
  ],
}
const graph = buildWorkflowGraph(definition)
/** g, a, b, c drawn as one box: its edges out are e4 and e5 to x and e6 to end. */
const collapse: Collapse = { regions: [{ split: 1, members: [1, 2, 3, 4], parent: null }], collapsed: new Set([1]) }
const layout = layoutWorkflow(graph, new Map(), collapse)

describe('edges into and out of a box are drawn one per box and node', () => {
  it('draws e4 and e5 to x as one edge, the first, and keeps lone edges as they are', () => {
    expect(layout.merged.get(4)).toEqual([4, 5])
    expect(layout.mergedInto.get(5)).toBe(4)
    expect(layout.routes.has(4)).toBe(true)
    expect(layout.routes.has(5)).toBe(false)
    expect(layout.routes.has(0)).toBe(true)
    expect(layout.routes.has(6)).toBe(true)
    expect(layout.merged.has(0)).toBe(false)
    expect(layout.merged.has(6)).toBe(false)
  })

  it('merges nothing without a box, and never two edges between plain nodes', () => {
    const plain = layoutWorkflow(graph)
    expect(plain.merged.size).toBe(0)
    expect(plain.mergedInto.size).toBe(0)
    const parallel = buildWorkflowGraph({
      id: 'p',
      nodes: [
        { id: 's', type: 'START' },
        { id: 't', type: 'END' },
      ],
      edges: [
        { id: 'p1', source_id: 's', target_id: 't' },
        { id: 'p2', source_id: 's', target_id: 't' },
      ],
    })
    expect(layoutWorkflow(parallel, new Map(), { regions: [], collapsed: new Set() }).routes.size).toBe(2)
  })

  it('labels the drawn edge with how many it stands for and lists their ids in its tooltip', () => {
    const edges = toFlowEdges(graph, layout, { selection: null, focus: null })
    const drawn = edges.find((e) => e.id === 'e4')!
    expect(drawn.data?.condition).toBe(mergedLabel(2))
    expect(drawn.data?.order).toBeNull()
    expect(drawn.data?.stands).toBe(2)
    expect(drawn.data?.title).toBe('e4, e5')
    expect(drawn.domAttributes).toMatchObject({ 'data-merged': 2 })
    expect(edges.find((e) => e.id === 'e5')).toBeUndefined()
    expect(edges.find((e) => e.id === 'e6')?.data?.stands).toBe(1)
  })

  it('draws a selected merged-away edge as the edge that stands for it', () => {
    expect(displayKey({ element: 'edge', index: 5, id: 'e5' }, layout)).toBe('e4')
    expect(displayKey({ element: 'edge', index: 6, id: 'e6' }, layout)).toBe('e6')
    const edges = toFlowEdges(graph, layout, { selection: { element: 'edge', index: 5, id: 'e5' }, focus: null })
    expect(edges.find((e) => e.id === 'e4')?.selected).toBe(true)
  })

  it('puts the marker of a merged-away edge on the box', () => {
    const marker: CanvasMarker = { severity: 'warning', errors: 0, warnings: 1, description: 'w' }
    const out = rollUpMarkers(new Map([['e5', marker]]), graph, layout)
    expect(out.get('e5')).toBeUndefined()
    expect(out.get('r1')).toMatchObject({ warnings: 1 })
  })
})
