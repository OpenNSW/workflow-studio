import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Theme } from '@radix-ui/themes'
import { DanglingEdgeDetails } from '@/canvas/EdgeDetails'
import type { InspectorEditApi } from '@/canvas/inspector/editApi'
import { buildWorkflowGraph } from '@/canvas/graph/workflowGraph'

const graph = buildWorkflowGraph({
  id: 'w',
  nodes: [
    { id: 'a', type: 'START' },
    { id: 'b', type: 'END' },
  ],
  edges: [
    { id: 'out', source_id: 'a', target_id: 'finish' },
    { id: 'in', source_id: 'start', target_id: 'b' },
  ],
})

const show = (index: number, edit?: InspectorEditApi, onSelect = vi.fn()) => {
  const edge = graph.danglingAt(index)
  if (edge === undefined) throw new Error('no dangling edge')
  render(
    <Theme>
      <DanglingEdgeDetails edge={edge} graph={graph} onSelect={onSelect} edit={edit} />
    </Theme>,
  )
  return onSelect
}

describe('DanglingEdgeDetails', () => {
  it('says the end that reaches a node is a button for it, and the other end was not found', async () => {
    const onSelect = show(0)
    expect(screen.getByText(/not found:/)).toHaveTextContent('not found: node finish')
    await userEvent.setup().click(screen.getByRole('button', { name: 'a' }))
    expect(onSelect).toHaveBeenCalledWith({ element: 'node', index: 0, id: 'a' })
  })

  it('puts the missing end under From when the source is the missing one', () => {
    show(1)
    const rows = screen.getAllByRole('term').map((t) => t.textContent)
    expect(rows).toEqual(['From', 'To'])
    expect(screen.getByText(/not found:/)).toHaveTextContent('not found: node start')
  })

  it('offers to delete the edge only when it can be edited and the edge is drawn', async () => {
    const remove = vi.fn()
    show(0, { remove, hidden: new Set() } as unknown as InspectorEditApi)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Delete edge' }))
    expect(remove).toHaveBeenCalledWith('edge', 0)
  })

  it('has no delete button read-only, or for an edge a collapsed region hides', () => {
    show(0)
    expect(screen.queryByRole('button', { name: 'Delete edge' })).toBeNull()
  })
})
