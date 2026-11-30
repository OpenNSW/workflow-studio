import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { Theme } from '@radix-ui/themes'
import type { WorkflowDefinition } from '@/domain/artifacts/types'
import { findRegions } from '@/domain/workflowRegions'
import { layoutWorkflow } from '@/canvas/graph/layout'
import type { Chosen } from '@/canvas/graph/selection'
import { buildWorkflowGraph } from '@/canvas/graph/workflowGraph'
import { WorkflowCanvas } from '@/canvas/WorkflowCanvas'

const definition: WorkflowDefinition = {
  id: 'w',
  nodes: [
    { id: 'start', type: 'START' },
    { id: 'fan', type: 'GATEWAY', gateway_type: 'BATCH_SPLIT' },
    { id: 'work', type: 'TASK', task_template_id: 'tt' },
    { id: 'merge', type: 'GATEWAY', gateway_type: 'BATCH_JOIN', batch_join: { gateway_node_id: 'fan' } },
    { id: 'end', type: 'END' },
  ],
  edges: [
    { id: 'e0', source_id: 'start', target_id: 'fan' },
    { id: 'e1', source_id: 'fan', target_id: 'work' },
    { id: 'e2', source_id: 'work', target_id: 'merge' },
    { id: 'e3', source_id: 'work', target_id: 'gone' },
    { id: 'e4', source_id: 'merge', target_id: 'end' },
  ],
}
const graph = buildWorkflowGraph(definition)
const layout = layoutWorkflow(graph, new Map(), { regions: findRegions(definition), collapsed: new Set([1]) })

function show(focusRequest: Chosen, onReveal = vi.fn()) {
  render(
    <Theme>
      <div style={{ width: 800, height: 600 }}>
        <WorkflowCanvas
          graph={graph}
          layout={layout}
          selection={focusRequest}
          onSelect={() => undefined}
          focusRequest={focusRequest}
          onReveal={onReveal}
        />
      </div>
    </Theme>,
  )
  return onReveal
}

describe('a focus request for something a collapsed region hides', () => {
  it('asks for the region of a hidden node to be revealed', async () => {
    const onReveal = show({ element: 'node', index: 2, id: 'work' })
    await waitFor(() => expect(onReveal).toHaveBeenCalledWith(2))
    await screen.findByRole('region', { name: 'Workflow canvas' })
  })

  it('asks for the region of a hidden edge to be revealed, by the edge’s source', async () => {
    const onReveal = show({ element: 'edge', index: 2, id: 'e2' })
    await waitFor(() => expect(onReveal).toHaveBeenCalledWith(2))
  })

  it('does the same for a dangling edge whose anchor is hidden', async () => {
    const onReveal = show({ element: 'edge', index: 3, id: 'e3' })
    await waitFor(() => expect(onReveal).toHaveBeenCalledWith(2))
  })

  it('reveals nothing for an edge that is drawn', async () => {
    const onReveal = show({ element: 'edge', index: 0, id: 'e0' })
    await screen.findByRole('region', { name: 'Workflow canvas' })
    await new Promise((r) => setTimeout(r, 50))
    expect(onReveal).not.toHaveBeenCalled()
  })
})
