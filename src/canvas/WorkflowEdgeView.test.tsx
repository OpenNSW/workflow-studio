import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import { ReactFlowProvider } from '@xyflow/react'
import type { WorkflowDefinition } from '@/domain/artifacts/types'
import { buildWorkflowGraph } from '@/canvas/graph/workflowGraph'
import { layoutWorkflow } from '@/canvas/graph/layout'
import { toFlowEdges } from '@/canvas/canvasModel'
import { WorkflowEdgeView } from '@/canvas/WorkflowEdgeView'

const long = "item.inspection_type == 'lab' && item.lab_sample_method == 'drawn_at_site'"
const definition: WorkflowDefinition = {
  id: 'w',
  nodes: [
    { id: 'gate', type: 'GATEWAY', gateway_type: 'EXCLUSIVE_SPLIT' },
    { id: 'a', type: 'TASK' },
    { id: 'b', type: 'TASK' },
    { id: 'c', type: 'TASK' },
  ],
  edges: [
    { id: 'e1', source_id: 'gate', target_id: 'a', condition: long },
    { id: 'e2', source_id: 'gate', target_id: 'b' },
    { id: 'e3', source_id: 'a', target_id: 'c' },
  ],
}
const graph = buildWorkflowGraph(definition)
const layout = layoutWorkflow(graph)

function draw(index: number, path: 'on' | 'off' | null = null) {
  const edge = toFlowEdges(graph, layout, { selection: null, focus: null })[index]
  const props = { ...edge, data: { ...edge.data!, path } } as unknown as Parameters<typeof WorkflowEdgeView>[0]
  const { container } = render(
    <ReactFlowProvider>
      <svg>
        <WorkflowEdgeView {...props} />
      </svg>
    </ReactFlowProvider>,
  )
  return container
}

describe('WorkflowEdgeView', () => {
  it('shows the condition as its summary and keeps the full condition in a title outside the text', () => {
    const c = draw(0)
    expect([...c.querySelectorAll('text')].map((t) => t.textContent)).toEqual(['lab · drawn_at_site', '1'])
    const title = c.querySelector('title[data-title="condition"]')
    expect(title?.textContent).toBe(long)
    expect(title?.closest('text')).toBeNull()
  })

  it('names the order of an evaluated branch in a title beside the badge, not in its text', () => {
    const c = draw(1)
    expect(c.querySelector('title[data-title="order"]')?.textContent).toBe('Checked 2nd of 2')
    expect([...c.querySelectorAll('text')].map((t) => t.textContent)).toEqual(['2'])
    expect(draw(0).querySelector('title[data-title="order"]')?.textContent).toBe('Checked 1st of 2')
  })

  it('has the source → target tooltip, and no label, for a plain edge', () => {
    const c = draw(2)
    expect(c.querySelector('title')?.textContent).toBe('a → c')
    expect(c.querySelector('title[data-title]')).toBeNull()
    expect(c.querySelectorAll('text')).toHaveLength(0)
  })

  it('dims an edge that is off the highlighted paths', () => {
    expect(draw(2, 'off').querySelector('g')).toHaveStyle({ opacity: '0.3' })
    expect(draw(2, 'on').querySelector('g')?.getAttribute('style')).toBeNull()
  })
})
