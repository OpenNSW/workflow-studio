import { describe, expect, it } from 'vitest'
import type { WorkflowDefinition } from '@/domain/artifacts/types'
import { buildWorkflowGraph } from '@/canvas/graph/workflowGraph'

describe('buildWorkflowGraph', () => {
  it('classifies kinds, with unknown types as unknown, and labels by name, id or (no id)', () => {
    const graph = buildWorkflowGraph({
      id: 'w',
      nodes: [
        { id: 's', type: 'START', name: 'Begin' },
        { id: 'x', type: 'WAIT' },
        { id: '', type: 'END' },
        { id: 'g', type: 'GATEWAY', gateway_type: 'EXCLUSIVE_SPLIT' },
        { id: 't', type: 'TASK', task_template_id: 'tt' },
      ],
      edges: [],
    })
    expect(graph.nodes.map((n) => [n.kind, n.label])).toEqual([
      ['START', 'Begin'],
      ['unknown', 'x'],
      ['END', '(no id)'],
      ['GATEWAY', 'g'],
      ['TASK', 't'],
    ])
    expect(graph.nodes[3].gatewayType).toBe('EXCLUSIVE_SPLIT')
    expect(graph.nodes[4].taskTemplateId).toBe('tt')
    expect(graph.nodeAt(2)?.id).toBe('')
  })

  it('lists an edge to a missing node, naming each missing end, and draws the rest', () => {
    const definition: WorkflowDefinition = {
      id: 'w',
      nodes: [{ id: 'a', type: 'START' }],
      edges: [
        { id: 'e1', source_id: 'zz', target_id: 'yy' },
        { id: 'e2', source_id: 'a', target_id: 'yy' },
      ],
    }
    const graph = buildWorkflowGraph(definition)
    expect(graph.edges).toEqual([])
    expect(graph.cantDraw).toEqual([
      {
        element: 'edge',
        index: 0,
        id: 'e1',
        missing: [
          { end: 'source', nodeId: 'zz' },
          { end: 'target', nodeId: 'yy' },
        ],
      },
      { element: 'edge', index: 1, id: 'e2', missing: [{ end: 'target', nodeId: 'yy' }] },
    ])
  })

  it('draws the first of a repeated node id and resolves edges to it', () => {
    const graph = buildWorkflowGraph({
      id: 'w',
      nodes: [
        { id: 'a', type: 'START' },
        { id: 'b', type: 'END' },
        { id: 'a', type: 'END' },
      ],
      edges: [{ id: 'e', source_id: 'a', target_id: 'b' }],
    })
    expect(graph.nodes.map((n) => n.index)).toEqual([0, 1])
    expect(graph.cantDraw).toEqual([{ element: 'node', index: 2, id: 'a', firstIndex: 0 }])
    expect(graph.edges[0].source).toBe(0)
  })

  it('counts every out-edge of a source for position, including ones that are not drawn', () => {
    const graph = buildWorkflowGraph({
      id: 'w',
      nodes: [
        { id: 'a', type: 'GATEWAY', gateway_type: 'EXCLUSIVE_SPLIT' },
        { id: 'b', type: 'END' },
      ],
      edges: [
        { id: 'e1', source_id: 'a', target_id: 'gone' },
        { id: 'e2', source_id: 'a', target_id: 'b', condition: 'x' },
        { id: 'e3', source_id: 'a', target_id: 'b', condition: '' },
      ],
    })
    expect(graph.edges.map((e) => [e.id, e.order, e.outPosition, e.condition])).toEqual([
      ['e2', 2, { position: 2, of: 3 }, 'x'],
      ['e3', 3, { position: 3, of: 3 }, null],
    ])
  })

  it('gives no order or merge order for edges of other gateways or non-gateways', () => {
    const graph = buildWorkflowGraph({
      id: 'w',
      nodes: [
        { id: 'a', type: 'GATEWAY', gateway_type: 'EXCLUSIVE_JOIN' },
        { id: 'b', type: 'TASK', gateway_type: 'EXCLUSIVE_SPLIT' },
      ],
      edges: [
        { id: 'e1', source_id: 'a', target_id: 'b' },
        { id: 'e2', source_id: 'b', target_id: 'a' },
      ],
    })
    expect(graph.edges.map((e) => [e.order, e.mergeOrder])).toEqual([
      [null, null],
      [null, null],
    ])
  })

  it('handles an empty workflow', () => {
    const graph = buildWorkflowGraph({ id: 'w', nodes: [], edges: [] })
    expect(graph.nodes).toEqual([])
    expect(graph.nodeAt(0)).toBeUndefined()
    expect(graph.edgeAt(0)).toBeUndefined()
  })
})
