// Fixture: test/fixtures/acceptance/workspace-npqs (see SOURCES.md there), npqs_visual_sample_draw/workflow.json, and
// edited copies of its definition.
import { describe, expect, it } from 'vitest'
import type { WorkflowDefinition } from '@/domain/artifacts/types'
import { buildWorkflowGraph } from '@/canvas/graph/workflowGraph'
import { reconcileSelection } from '@/canvas/graph/selection'
import { loadFixture, workflowDefinition } from '@/test/acceptance/canvasApp'

async function sampleDraw(): Promise<WorkflowDefinition> {
  const { workspace } = await loadFixture('workspace-npqs')
  return workflowDefinition(workspace, 'npqs', 'npqs_visual_sample_draw')
}

describe('AT-D1: a stale selection is dropped, never moved to another entry', () => {
  it('AT-D1: a selection whose index still holds its id is kept', async () => {
    const graph = buildWorkflowGraph(await sampleDraw())
    const node = { element: 'node', index: 1, id: 'review_application' } as const
    const edge = { element: 'edge', index: 1, id: 'e2' } as const
    expect(reconcileSelection(graph, node)).toEqual(node)
    expect(reconcileSelection(graph, edge)).toEqual(edge)
    expect(reconcileSelection(graph, null)).toBeNull()
  })

  it('AT-D1: removing a node before the selected one gives null, not the node that moved into its index', async () => {
    const definition = await sampleDraw()
    const changed: WorkflowDefinition = { ...definition, nodes: definition.nodes.slice(1), edges: definition.edges }
    const graph = buildWorkflowGraph(changed)
    expect(graph.nodeAt(1)?.id).toBe('end')
    expect(reconcileSelection(graph, { element: 'node', index: 1, id: 'review_application' })).toBeNull()
    expect(reconcileSelection(graph, { element: 'node', index: 2, id: 'end' })).toBeNull()
  })

  it('AT-D1: the same index with another id gives null, for nodes and edges', async () => {
    const definition = await sampleDraw()
    const renamed: WorkflowDefinition = {
      ...definition,
      nodes: definition.nodes.map((n, i) => (i === 1 ? { ...n, id: 'review_renamed' } : n)),
      edges: definition.edges.map((e, i) => (i === 0 ? { ...e, id: 'e1_renamed' } : e)),
    }
    const graph = buildWorkflowGraph(renamed)
    expect(reconcileSelection(graph, { element: 'node', index: 1, id: 'review_application' })).toBeNull()
    expect(reconcileSelection(graph, { element: 'edge', index: 0, id: 'e1' })).toBeNull()
  })

  it('AT-D1: an entry that is not drawn (an edge to a missing node) is not a valid selection', async () => {
    const definition = await sampleDraw()
    const broken: WorkflowDefinition = {
      ...definition,
      edges: definition.edges.map((e) => (e.id === 'e2' ? { ...e, target_id: 'finish' } : e)),
    }
    const graph = buildWorkflowGraph(broken)
    expect(graph.edgeAt(1)).toBeUndefined()
    expect(reconcileSelection(graph, { element: 'edge', index: 1, id: 'e2' })).toBeNull()
  })
})
