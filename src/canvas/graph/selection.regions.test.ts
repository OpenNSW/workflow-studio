import { describe, expect, it } from 'vitest'
import type { WorkflowDefinition } from '@/domain/artifacts/types'
import { findRegions } from '@/domain/workflowRegions'
import { buildWorkflowGraph } from '@/canvas/graph/workflowGraph'
import { layoutWorkflow } from '@/canvas/graph/layout'
import { displayKey, focusOrder, selectionOfKey } from '@/canvas/graph/selection'

const definition: WorkflowDefinition = {
  id: 'w',
  nodes: [
    { id: 'start', type: 'START' },
    { id: 'fan', type: 'GATEWAY', gateway_type: 'BATCH_SPLIT' },
    { id: 'work', type: 'TASK' },
    { id: 'merge', type: 'GATEWAY', gateway_type: 'BATCH_JOIN', batch_join: { gateway_node_id: 'fan' } },
    { id: 'end', type: 'END' },
  ],
  edges: [
    { id: 'e0', source_id: 'start', target_id: 'fan' },
    { id: 'e1', source_id: 'fan', target_id: 'work' },
    { id: 'e2', source_id: 'work', target_id: 'merge' },
    { id: 'e3', source_id: 'merge', target_id: 'end' },
  ],
}
const graph = buildWorkflowGraph(definition)
const collapsed = layoutWorkflow(graph, new Map(), { regions: findRegions(definition), collapsed: new Set([1]) })

describe('region keys', () => {
  it('a region key names the split node it starts from', () => {
    expect(selectionOfKey(graph, 'r1')).toEqual({ element: 'node', index: 1, id: 'fan' })
    expect(selectionOfKey(graph, 'r99')).toBeNull()
    expect(selectionOfKey(graph, 'x1')).toBeNull()
  })

  it('displayKey draws a hidden node as its region’s box, and anything else as itself', () => {
    expect(displayKey({ element: 'node', index: 2, id: 'work' }, collapsed)).toBe('r1')
    expect(displayKey({ element: 'node', index: 1, id: 'fan' }, collapsed)).toBe('r1')
    expect(displayKey({ element: 'node', index: 4, id: 'end' }, collapsed)).toBe('n4')
    expect(displayKey({ element: 'edge', index: 2, id: 'e2' }, collapsed)).toBe('e2')
    expect(displayKey({ element: 'node', index: 2, id: 'work' })).toBe('n2')
  })

  it('focusOrder puts the box where its split was and leaves out hidden nodes and inside edges', () => {
    expect(focusOrder(graph, collapsed).map((c) => `${c.element}${c.index}`)).toEqual([
      'node0',
      'node1',
      'node4',
      'edge0',
      'edge3',
    ])
    expect(focusOrder(graph).map((c) => `${c.element}${c.index}`)).toEqual([
      'node0',
      'node1',
      'node2',
      'node3',
      'node4',
      'edge0',
      'edge1',
      'edge2',
      'edge3',
    ])
  })
})
